package game

import "testing"

func TestDecideWinners_Tie(t *testing.T) {
	room := &Room{
		Players: map[string]*Player{
			"a": {ID: "a", InRound: true, Choice: "rock"},
			"b": {ID: "b", InRound: true, Choice: "paper"},
			"c": {ID: "c", InRound: true, Choice: "scissors"},
		},
	}
	result := DecideWinners(room)
	if result.WinnerChoice != "" || len(result.Winners) != 0 {
		t.Fatalf("expected tie, got %+v", result)
	}
}

func TestDecideWinners_RockBeatsScissors(t *testing.T) {
	room := &Room{
		Players: map[string]*Player{
			"a": {ID: "a", InRound: true, Choice: "rock"},
			"b": {ID: "b", InRound: true, Choice: "scissors"},
		},
	}
	result := DecideWinners(room)
	if result.WinnerChoice != "rock" || len(result.Winners) != 1 || result.Winners[0] != "a" {
		t.Fatalf("unexpected result: %+v", result)
	}
}

func TestEnsureBotPresence(t *testing.T) {
	room := &Room{
		ID:      "abc",
		Players: map[string]*Player{"p1": {ID: "p1"}},
	}
	EnsureBotPresence(room)
	if _, ok := room.Players[BotID("abc")]; !ok {
		t.Fatal("expected bot for solo human")
	}

	room.Players["p2"] = &Player{ID: "p2"}
	EnsureBotPresence(room)
	if _, ok := room.Players[BotID("abc")]; ok {
		t.Fatal("expected bot removed when two humans present")
	}
}
