package game

import "time"

type Phase string

const (
	PhaseLobby     Phase = "lobby"
	PhaseCountdown Phase = "countdown"
	PhaseReveal    Phase = "reveal"
)

type Player struct {
	ID      string
	Name    string
	Ready   bool
	InRound bool
	Choice  string
	Wins    int
}

type Room struct {
	ID                 string
	HostID             string
	Phase              Phase
	IsPublic           bool
	Players            map[string]*Player
	RoundPlayers       map[string]struct{}
	CountdownRemaining int
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

type PublicPlayer struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Ready   bool   `json:"ready"`
	InRound bool   `json:"inRound"`
	Wins    int    `json:"wins"`
}

type PublicRoomState struct {
	ID                 string         `json:"id"`
	Phase              Phase          `json:"phase"`
	HostID             string         `json:"hostId"`
	IsPublic           bool           `json:"isPublic"`
	CountdownRemaining int            `json:"countdownRemaining"`
	Players            []PublicPlayer `json:"players"`
}

type PublicRoomEntry struct {
	ID        string `json:"id"`
	Players   int    `json:"players"`
	IsPublic  bool   `json:"isPublic"`
	UpdatedAt int64  `json:"updatedAt"`
}

type WinnerResult struct {
	WinnerChoice string
	Winners      []string
}

type ResultPlayer struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Choice string `json:"choice"`
}

type ResultsPayload struct {
	WinnerChoice string         `json:"winnerChoice"`
	WinnerIDs    []string       `json:"winnerIds"`
	Players      []ResultPlayer `json:"players"`
}
