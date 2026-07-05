package game

import (
	"sort"
	"strings"
)

func sortPublicPlayers(players []PublicPlayer) {
	sort.Slice(players, func(i, j int) bool {
		return playerLess(players[i].Name, players[j].Name, players[i].ID, players[j].ID)
	})
}

func sortResultPlayers(players []ResultPlayer) {
	sort.Slice(players, func(i, j int) bool {
		return playerLess(players[i].Name, players[j].Name, players[i].ID, players[j].ID)
	})
}

func playerLess(nameI, nameJ, idI, idJ string) bool {
	ni := strings.ToLower(nameI)
	nj := strings.ToLower(nameJ)
	if ni != nj {
		return ni < nj
	}
	return idI < idJ
}
