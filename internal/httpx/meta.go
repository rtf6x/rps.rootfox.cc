package httpx

import (
	"fmt"
	"net/http"
	"strings"

	"gitlab.com/rootfox/rps.rootfox.cc/internal/view"
)

const siteName = "Socket RPS"

func BaseMeta(r *http.Request) view.Meta {
	baseURL := baseURL(r)
	return view.Meta{
		Title: "Rock–Paper–Scissors — Socket RPS",
		Desc:  "Create a room, share a link, and play in real time. No signup, no database.",
		URL:   baseURL + requestPath(r),
		Image: baseURL + "/img/og.png",
	}
}

func baseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if proto := r.Header.Get("X-Forwarded-Proto"); proto != "" {
		scheme = proto
	}
	return fmt.Sprintf("%s://%s", scheme, r.Host)
}

func requestPath(r *http.Request) string {
	if r.URL.Path == "" {
		return "/"
	}
	return r.URL.Path
}

func WithMeta(r *http.Request, overrides view.Meta) view.Meta {
	meta := BaseMeta(r)
	if overrides.Title != "" {
		meta.Title = overrides.Title
	}
	if overrides.Desc != "" {
		meta.Desc = overrides.Desc
	}
	if overrides.URL != "" {
		meta.URL = overrides.URL
	}
	if overrides.Image != "" {
		meta.Image = overrides.Image
	}
	return meta
}

func NormalizeRoomID(roomID string) string {
	return strings.ToLower(strings.TrimSpace(roomID))
}
