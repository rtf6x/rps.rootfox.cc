package httpx

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"gitlab.com/rootfox/rps.rootfox.cc/internal/game"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/view"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/ws"
	"gitlab.com/rootfox/rps.rootfox.cc/templates"
)

type Server struct {
	Store     *game.Store
	Hub       *ws.Hub
	PublicDir string
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()

	r.Get("/ws", s.Hub.HandleWS)

	r.Get("/", s.handleIndex)
	r.Get("/create", s.handleCreate)
	r.Get("/r/{roomId}", s.handleRoom)
	r.Get("/api/rooms", s.handleAPIRooms)

	fileServer := http.FileServer(http.Dir(s.PublicDir))
	r.NotFound(fileServer.ServeHTTP)

	return r
}

func (s *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
	base := baseURL(r)
	meta := WithMeta(r, view.Meta{
		Title: "Rock–Paper–Scissors — play online with friends",
		URL:   base + "/",
	})
	data := view.PageData{
		SiteName: siteName,
		Meta:     meta,
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	templates.Index(data).Render(r.Context(), w)
}

func (s *Server) handleCreate(w http.ResponseWriter, r *http.Request) {
	id := strings.Split(uuid.NewString(), "-")[0]
	http.Redirect(w, r, "/r/"+id, http.StatusFound)
}

func (s *Server) handleRoom(w http.ResponseWriter, r *http.Request) {
	roomID := NormalizeRoomID(chi.URLParam(r, "roomId"))
	base := baseURL(r)
	meta := WithMeta(r, view.Meta{
		Title: fmt.Sprintf("Room %s — Socket RPS", roomID),
		Desc:  "Join the room, hit “Ready”, and play a round of Rock–Paper–Scissors! 🎮",
		URL:   fmt.Sprintf("%s/r/%s", base, roomID),
	})
	data := view.RoomPageData{
		PageData: view.PageData{
			SiteName: siteName,
			Meta:     meta,
		},
		RoomID: roomID,
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	templates.Room(data).Render(r.Context(), w)
}

func (s *Server) handleAPIRooms(w http.ResponseWriter, r *http.Request) {
	list := s.Store.ListPublic()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(list)
}
