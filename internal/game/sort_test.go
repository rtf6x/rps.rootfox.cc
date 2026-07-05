package game

import "testing"

func TestSortPublicPlayers_ByName(t *testing.T) {
	players := []PublicPlayer{
		{ID: "b", Name: "Zoe"},
		{ID: "a", Name: "alice"},
		{ID: "c", Name: "Bob"},
	}
	sortPublicPlayers(players)
	if players[0].Name != "alice" || players[1].Name != "Bob" || players[2].Name != "Zoe" {
		t.Fatalf("unexpected order: %+v", players)
	}
}

func TestSortPublicPlayers_SameNameByID(t *testing.T) {
	players := []PublicPlayer{
		{ID: "z", Name: "Player"},
		{ID: "a", Name: "Player"},
	}
	sortPublicPlayers(players)
	if players[0].ID != "a" || players[1].ID != "z" {
		t.Fatalf("expected id tie-break, got %+v", players)
	}
}
