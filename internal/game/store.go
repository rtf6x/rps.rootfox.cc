package game

import (
	"sort"
	"sync"
	"time"
)

type Store struct {
	mu    sync.RWMutex
	rooms map[string]*Room
}

func NewStore() *Store {
	return &Store{
		rooms: make(map[string]*Room),
	}
}

func (s *Store) EnsureRoom(roomID string) *Room {
	s.mu.Lock()
	defer s.mu.Unlock()

	room, ok := s.rooms[roomID]
	if ok {
		return room
	}

	now := time.Now()
	room = &Room{
		ID:           roomID,
		Phase:        PhaseLobby,
		IsPublic:     true,
		Players:      make(map[string]*Player),
		RoundPlayers: make(map[string]struct{}),
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	s.rooms[roomID] = room
	return room
}

func (s *Store) Get(roomID string) (*Room, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	room, ok := s.rooms[roomID]
	return room, ok
}

func (s *Store) Delete(roomID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.rooms, roomID)
}

func (s *Store) Mutate(roomID string, fn func(*Room)) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	room, ok := s.rooms[roomID]
	if !ok {
		return false
	}
	fn(room)
	return true
}

func (s *Store) ListPublic() []PublicRoomEntry {
	s.mu.RLock()
	defer s.mu.RUnlock()

	list := make([]PublicRoomEntry, 0)
	for _, room := range s.rooms {
		humans := HumanCount(room)
		if !room.IsPublic || humans == 0 {
			continue
		}
		list = append(list, PublicRoomEntry{
			ID:        room.ID,
			Players:   humans,
			IsPublic:  room.IsPublic,
			UpdatedAt: room.UpdatedAt.UnixMilli(),
		})
	}

	sort.Slice(list, func(i, j int) bool {
		if list[i].Players != list[j].Players {
			return list[i].Players > list[j].Players
		}
		return list[i].UpdatedAt > list[j].UpdatedAt
	})

	return list
}

func BuildPublicRoomState(room *Room) PublicRoomState {
	players := make([]PublicPlayer, 0, len(room.Players))
	for id, p := range room.Players {
		players = append(players, PublicPlayer{
			ID:      id,
			Name:    p.Name,
			Ready:   p.Ready,
			InRound: p.InRound,
			Wins:    p.Wins,
		})
	}

	sortPublicPlayers(players)

	return PublicRoomState{
		ID:                 room.ID,
		Phase:              room.Phase,
		HostID:             room.HostID,
		IsPublic:           room.IsPublic,
		CountdownRemaining: room.CountdownRemaining,
		Players:            players,
	}
}

func DecideWinners(room *Room) WinnerResult {
	entries := make([][2]string, 0)
	choices := make([]string, 0)

	for id, p := range room.Players {
		if !p.InRound {
			continue
		}
		entries = append(entries, [2]string{id, p.Choice})
		if p.Choice != "" {
			choices = append(choices, p.Choice)
		}
	}

	distinct := uniqueStrings(choices)
	if len(distinct) != 2 {
		return WinnerResult{}
	}

	a, b := distinct[0], distinct[1]
	winnerChoice := a
	if beats[a] != b {
		winnerChoice = b
	}

	winners := make([]string, 0)
	for _, entry := range entries {
		if entry[1] == winnerChoice {
			winners = append(winners, entry[0])
		}
	}

	return WinnerResult{
		WinnerChoice: winnerChoice,
		Winners:      winners,
	}
}

func uniqueStrings(items []string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, item := range items {
		if _, ok := seen[item]; ok {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}
