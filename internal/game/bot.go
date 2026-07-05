package game

import (
	"math/rand"
	"strings"
	"time"
)

const BotName = "🤖 Bot"

var beats = map[string]string{
	"rock":     "scissors",
	"paper":    "rock",
	"scissors": "paper",
}

func BotID(roomID string) string {
	return "bot_" + roomID
}

func IsBotID(id string) bool {
	return strings.HasPrefix(id, "bot_")
}

func HumanCount(room *Room) int {
	n := 0
	for id := range room.Players {
		if !IsBotID(id) {
			n++
		}
	}
	return n
}

func FirstHumanID(room *Room) string {
	for id := range room.Players {
		if !IsBotID(id) {
			return id
		}
	}
	return ""
}

func RandomChoice() string {
	opts := []string{"rock", "paper", "scissors"}
	return opts[rand.Intn(len(opts))]
}

func AdjustChoice(playerChoice string) string {
	opts := make([]string, 0, 2)
	for _, v := range []string{"rock", "paper", "scissors"} {
		if v != playerChoice {
			opts = append(opts, v)
		}
	}
	return opts[rand.Intn(len(opts))]
}

func EnsureBotPresence(room *Room) {
	botID := BotID(room.ID)
	humans := HumanCount(room)
	_, hasBot := room.Players[botID]

	if humans == 1 && !hasBot {
		room.Players[botID] = &Player{
			ID:    botID,
			Name:  BotName,
			Ready: true,
		}
		if room.HostID == "" {
			room.HostID = FirstHumanID(room)
		}
		Touch(room)
	} else if (humans >= 2 || humans == 0) && hasBot {
		delete(room.Players, botID)
		Touch(room)
	}
}

func Touch(room *Room) {
	room.UpdatedAt = time.Now()
}
