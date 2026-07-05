package ws_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"gitlab.com/rootfox/rps.rootfox.cc/internal/game"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/ws"
)

func TestJoinRoomFlow(t *testing.T) {
	store := game.NewStore()
	hub := ws.NewHub(store)
	engine := game.NewEngine(store, hub.OnEngineEvent)
	hub.SetEngine(engine)

	server := httptest.NewServer(http.HandlerFunc(hub.HandleWS))
	defer server.Close()

	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws"
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()

	var connected map[string]any
	if err := readJSON(conn, &connected); err != nil {
		t.Fatalf("connected: %v", err)
	}
	if connected["type"] != "connected" {
		t.Fatalf("expected connected, got %#v", connected)
	}

	payload, _ := connected["payload"].(map[string]any)
	playerID, _ := payload["id"].(string)
	if playerID == "" {
		t.Fatal("missing player id")
	}

	send(conn, "joinRoom", map[string]any{
		"roomId": "testroom",
		"name":   "Alice",
	})

	var roomState map[string]any
	if err := readJSON(conn, &roomState); err != nil {
		t.Fatalf("roomState: %v", err)
	}
	if roomState["type"] != "roomState" {
		t.Fatalf("expected roomState, got %#v", roomState)
	}

	state, _ := roomState["payload"].(map[string]any)
	players, _ := state["players"].([]any)
	if len(players) != 2 {
		t.Fatalf("expected human + bot, got %d players", len(players))
	}
}

func readJSON(conn *websocket.Conn, out *map[string]any) error {
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	return conn.ReadJSON(out)
}

func send(conn *websocket.Conn, msgType string, payload any) {
	_ = conn.WriteJSON(map[string]any{
		"type":    msgType,
		"payload": payload,
	})
}
