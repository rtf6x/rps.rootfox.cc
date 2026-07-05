package game

import (
	"sync"
	"time"
)

type EventType string

const (
	EventRoomState    EventType = "roomState"
	EventGameStarting EventType = "gameStarting"
	EventTick         EventType = "tick"
	EventResults      EventType = "results"
)

type Event struct {
	Type    EventType
	RoomID  string
	Payload any
}

type Engine struct {
	store  *Store
	mu     sync.Mutex
	timers map[string]*roomTimers
	emit   func(Event)
}

type roomTimers struct {
	countdown *time.Ticker
	reveal    *time.Timer
}

func NewEngine(store *Store, emit func(Event)) *Engine {
	return &Engine{
		store:  store,
		timers: make(map[string]*roomTimers),
		emit:   emit,
	}
}

func (e *Engine) ClearTimers(roomID string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.clearTimersLocked(roomID)
}

func (e *Engine) clearTimersLocked(roomID string) {
	t, ok := e.timers[roomID]
	if !ok {
		return
	}
	if t.countdown != nil {
		t.countdown.Stop()
	}
	if t.reveal != nil {
		t.reveal.Stop()
	}
	delete(e.timers, roomID)
}

func (e *Engine) ResetToLobby(room *Room) {
	e.ClearTimers(room.ID)
	room.Phase = PhaseLobby
	room.CountdownRemaining = 0
	room.RoundPlayers = make(map[string]struct{})
	for _, p := range room.Players {
		p.Ready = IsBotID(p.ID)
		p.InRound = false
		p.Choice = ""
	}
	Touch(room)
}

func (e *Engine) BroadcastRoom(roomID string) {
	room, ok := e.store.Get(roomID)
	if !ok {
		return
	}
	e.emit(Event{
		Type:    EventRoomState,
		RoomID:  roomID,
		Payload: BuildPublicRoomState(room),
	})
}

func (e *Engine) StartGame(roomID string, countdownSeconds, revealSeconds int) {
	if countdownSeconds <= 0 {
		countdownSeconds = 3
	}
	if revealSeconds <= 0 {
		revealSeconds = 2
	}

	var (
		startSeconds int
		shouldStart  bool
	)

	ok := e.store.Mutate(roomID, func(room *Room) {
		e.mu.Lock()
		e.clearTimersLocked(roomID)
		e.mu.Unlock()

		EnsureBotPresence(room)

		roundPlayers := make(map[string]struct{})
		for id, p := range room.Players {
			if p.Ready {
				roundPlayers[id] = struct{}{}
			}
		}
		room.RoundPlayers = roundPlayers

		if len(roundPlayers) < 2 {
			e.resetToLobbyLocked(room)
			return
		}

		for id, p := range room.Players {
			p.InRound = false
			p.Choice = ""
			if _, inRound := roundPlayers[id]; inRound {
				p.InRound = true
			}
		}

		botID := BotID(room.ID)
		if _, inRound := roundPlayers[botID]; inRound {
			if bot, exists := room.Players[botID]; exists {
				bot.Choice = RandomChoice()
			}
		}

		room.Phase = PhaseCountdown
		room.CountdownRemaining = countdownSeconds
		Touch(room)
		startSeconds = room.CountdownRemaining
		shouldStart = true
	})

	if !ok {
		return
	}

	if !shouldStart {
		e.BroadcastRoom(roomID)
		return
	}

	e.emit(Event{
		Type:    EventGameStarting,
		RoomID:  roomID,
		Payload: map[string]int{"seconds": startSeconds},
	})
	e.BroadcastRoom(roomID)

	ticker := time.NewTicker(time.Second)
	e.mu.Lock()
	e.timers[roomID] = &roomTimers{countdown: ticker}
	e.mu.Unlock()

	go e.runCountdown(roomID, ticker, revealSeconds)
}

func (e *Engine) resetToLobbyLocked(room *Room) {
	room.Phase = PhaseLobby
	room.CountdownRemaining = 0
	room.RoundPlayers = make(map[string]struct{})
	for _, p := range room.Players {
		p.Ready = IsBotID(p.ID)
		p.InRound = false
		p.Choice = ""
	}
	Touch(room)
}

func (e *Engine) runCountdown(roomID string, ticker *time.Ticker, revealSeconds int) {
	defer ticker.Stop()

	for range ticker.C {
		var (
			tickSeconds *int
			finished    bool
		)

		ok := e.store.Mutate(roomID, func(room *Room) {
			room.CountdownRemaining--
			if room.CountdownRemaining > 0 {
				sec := room.CountdownRemaining
				tickSeconds = &sec
				return
			}
			finished = true
		})

		if !ok {
			e.ClearTimers(roomID)
			return
		}

		if tickSeconds != nil {
			e.emit(Event{
				Type:    EventTick,
				RoomID:  roomID,
				Payload: map[string]int{"seconds": *tickSeconds},
			})
			continue
		}

		if !finished {
			continue
		}

		e.mu.Lock()
		e.clearTimersLocked(roomID)
		e.mu.Unlock()

		var results ResultsPayload
		e.store.Mutate(roomID, func(room *Room) {
			result := DecideWinners(room)
			if result.WinnerChoice != "" && len(result.Winners) > 0 {
				for _, winnerID := range result.Winners {
					if p, exists := room.Players[winnerID]; exists {
						p.Wins++
					}
				}
			}

			resultsPlayers := make([]ResultPlayer, 0)
			for id, p := range room.Players {
				if !p.InRound {
					continue
				}
				resultsPlayers = append(resultsPlayers, ResultPlayer{
					ID:     id,
					Name:   p.Name,
					Choice: p.Choice,
				})
			}

			sortResultPlayers(resultsPlayers)

			room.Phase = PhaseReveal
			Touch(room)
			results = ResultsPayload{
				WinnerChoice: result.WinnerChoice,
				WinnerIDs:    result.Winners,
				Players:      resultsPlayers,
			}
		})

		e.BroadcastRoom(roomID)
		e.emit(Event{
			Type:    EventResults,
			RoomID:  roomID,
			Payload: results,
		})

		reveal := time.AfterFunc(time.Duration(revealSeconds)*time.Second, func() {
			e.store.Mutate(roomID, func(room *Room) {
				e.ResetToLobby(room)
				EnsureBotPresence(room)
			})
			e.BroadcastRoom(roomID)
		})

		e.mu.Lock()
		e.timers[roomID] = &roomTimers{reveal: reveal}
		e.mu.Unlock()
		return
	}
}

func (e *Engine) StopAll() {
	e.mu.Lock()
	defer e.mu.Unlock()
	for roomID := range e.timers {
		e.clearTimersLocked(roomID)
	}
}

func (e *Engine) MaybeStartGame(roomID string) {
	var shouldStart bool
	e.store.Mutate(roomID, func(room *Room) {
		if room.Phase != PhaseLobby {
			return
		}
		readyCount := 0
		for _, p := range room.Players {
			if p.Ready {
				readyCount++
			}
		}
		shouldStart = readyCount >= 2 && readyCount == len(room.Players)
	})
	if shouldStart {
		e.StartGame(roomID, 3, 2)
	}
}

func (e *Engine) OnPlayerDisconnect(roomID, playerID string) {
	var empty bool
	e.store.Mutate(roomID, func(room *Room) {
		delete(room.Players, playerID)
		room.HostID = FirstHumanID(room)
		EnsureBotPresence(room)
		empty = len(room.Players) == 0
		if empty {
			e.ClearTimers(roomID)
		} else {
			Touch(room)
		}
	})

	if empty {
		e.store.Delete(roomID)
		return
	}
	e.BroadcastRoom(roomID)
}
