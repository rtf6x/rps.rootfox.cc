package ws

import (
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"

	"gitlab.com/rootfox/rps.rootfox.cc/internal/game"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = (pongWait * 9) / 10
	maxMessageSize = 4096
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

type Hub struct {
	mu      sync.RWMutex
	clients map[string]*Client
	rooms   map[string]map[string]*Client
	store   *game.Store
	engine  *game.Engine
}

func (h *Hub) SetEngine(engine *game.Engine) {
	h.engine = engine
}

type Client struct {
	hub    *Hub
	id     string
	roomID string
	conn   *websocket.Conn
	send   chan []byte
}

type inboundMessage struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

func NewHub(store *game.Store) *Hub {
	return &Hub{
		clients: make(map[string]*Client),
		rooms:   make(map[string]map[string]*Client),
		store:   store,
	}
}

func (h *Hub) HandleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("ws upgrade: %v", err)
		return
	}

	client := &Client{
		hub:  h,
		id:   uuid.NewString(),
		conn: conn,
		send: make(chan []byte, 256),
	}

	h.register(client)
	client.writeConnected()

	go client.writePump()
	client.readPump()
}

func (h *Hub) register(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clients[c.id] = c
}

func (h *Hub) unregister(c *Client) {
	h.mu.Lock()
	if room, ok := h.rooms[c.roomID]; ok {
		delete(room, c.id)
		if len(room) == 0 {
			delete(h.rooms, c.roomID)
		}
	}
	delete(h.clients, c.id)
	h.mu.Unlock()

	if c.roomID != "" {
		h.engine.OnPlayerDisconnect(c.roomID, c.id)
	}

	close(c.send)
}

func (h *Hub) joinRoom(c *Client, roomID string) {
	roomID = strings.ToLower(strings.TrimSpace(roomID))
	if roomID == "" {
		return
	}

	h.mu.Lock()
	if c.roomID != "" && c.roomID != roomID {
		if oldRoom, ok := h.rooms[c.roomID]; ok {
			delete(oldRoom, c.id)
			if len(oldRoom) == 0 {
				delete(h.rooms, c.roomID)
			}
		}
		h.engine.OnPlayerDisconnect(c.roomID, c.id)
	}

	c.roomID = roomID
	if h.rooms[roomID] == nil {
		h.rooms[roomID] = make(map[string]*Client)
	}
	h.rooms[roomID][c.id] = c
	h.mu.Unlock()
}

func (h *Hub) BroadcastRoom(roomID, msgType string, payload any) {
	data, err := json.Marshal(map[string]any{
		"type":    msgType,
		"payload": payload,
	})
	if err != nil {
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, client := range h.rooms[roomID] {
		select {
		case client.send <- data:
		default:
		}
	}
}

func (h *Hub) OnEngineEvent(ev game.Event) {
	h.BroadcastRoom(ev.RoomID, string(ev.Type), ev.Payload)
}

func (c *Client) writeConnected() {
	c.sendJSON("connected", map[string]string{"id": c.id})
}

func (c *Client) sendJSON(msgType string, payload any) {
	data, err := json.Marshal(map[string]any{
		"type":    msgType,
		"payload": payload,
	})
	if err != nil {
		return
	}
	select {
	case c.send <- data:
	default:
	}
}

func (c *Client) readPump() {
	defer func() {
		c.hub.unregister(c)
		_ = c.conn.Close()
	}()

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		_, message, err := c.conn.ReadMessage()
		if err != nil {
			break
		}
		c.handleMessage(message)
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()

	for {
		select {
		case message, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, message); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (c *Client) handleMessage(raw []byte) {
	var msg inboundMessage
	if err := json.Unmarshal(raw, &msg); err != nil {
		return
	}

	switch msg.Type {
	case "joinRoom":
		c.handleJoinRoom(msg.Payload)
	case "setName":
		c.handleSetName(msg.Payload)
	case "setReady":
		c.handleSetReady(msg.Payload)
	case "setVisibility":
		c.handleSetVisibility(msg.Payload)
	case "choose":
		c.handleChoose(msg.Payload)
	}
}

type joinRoomPayload struct {
	RoomID string `json:"roomId"`
	Name   string `json:"name"`
}

func (c *Client) handleJoinRoom(raw json.RawMessage) {
	var payload joinRoomPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}

	roomID := strings.ToLower(strings.TrimSpace(payload.RoomID))
	if roomID == "" {
		return
	}

	name := strings.TrimSpace(payload.Name)
	if name == "" {
		name = "Player-" + randomSuffix(4)
	}
	if len(name) > 24 {
		name = name[:24]
	}

	c.hub.joinRoom(c, roomID)
	c.hub.store.EnsureRoom(roomID)

	c.hub.store.Mutate(roomID, func(room *game.Room) {
		room.Players[c.id] = &game.Player{
			ID:   c.id,
			Name: name,
		}
		if room.HostID == "" {
			room.HostID = c.id
		}
		game.EnsureBotPresence(room)
		game.Touch(room)
	})

	c.hub.engine.BroadcastRoom(roomID)
}

type setNamePayload struct {
	Name string `json:"name"`
}

func (c *Client) handleSetName(raw json.RawMessage) {
	if c.roomID == "" {
		return
	}

	var payload setNamePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}

	name := strings.TrimSpace(payload.Name)
	c.hub.store.Mutate(c.roomID, func(room *game.Room) {
		p, ok := room.Players[c.id]
		if !ok {
			return
		}
		if name != "" {
			if len(name) > 24 {
				name = name[:24]
			}
			p.Name = name
		}
		game.Touch(room)
	})
	c.hub.engine.BroadcastRoom(c.roomID)
}

type setReadyPayload struct {
	Ready bool `json:"ready"`
}

func (c *Client) handleSetReady(raw json.RawMessage) {
	if c.roomID == "" {
		return
	}

	var payload setReadyPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}

	c.hub.store.Mutate(c.roomID, func(room *game.Room) {
		if room.Phase != game.PhaseLobby {
			return
		}
		p, ok := room.Players[c.id]
		if !ok {
			return
		}
		p.Ready = payload.Ready
		game.EnsureBotPresence(room)
		game.Touch(room)
	})

	c.hub.engine.BroadcastRoom(c.roomID)
	c.hub.engine.MaybeStartGame(c.roomID)
}

type setVisibilityPayload struct {
	Public bool `json:"public"`
}

func (c *Client) handleSetVisibility(raw json.RawMessage) {
	if c.roomID == "" {
		return
	}

	var payload setVisibilityPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}

	c.hub.store.Mutate(c.roomID, func(room *game.Room) {
		if room.HostID != c.id {
			return
		}
		room.IsPublic = payload.Public
		game.Touch(room)
	})
	c.hub.engine.BroadcastRoom(c.roomID)
}

type choosePayload struct {
	Choice string `json:"choice"`
}

func (c *Client) handleChoose(raw json.RawMessage) {
	if c.roomID == "" {
		return
	}

	var payload choosePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}

	choice := payload.Choice
	if choice != "rock" && choice != "paper" && choice != "scissors" {
		return
	}

	c.hub.store.Mutate(c.roomID, func(room *game.Room) {
		if room.Phase != game.PhaseCountdown || room.CountdownRemaining <= 0 {
			return
		}
		p, ok := room.Players[c.id]
		if !ok || !p.InRound {
			return
		}
		p.Choice = choice

		botID := game.BotID(room.ID)
		if _, inRound := room.RoundPlayers[botID]; inRound {
			if bot, exists := room.Players[botID]; exists {
				bot.Choice = game.AdjustChoice(choice)
			}
		}
		game.Touch(room)
	})
}
