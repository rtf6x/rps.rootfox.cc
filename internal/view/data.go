package view

type Meta struct {
	Title string
	Desc  string
	URL   string
	Image string
}

type PageData struct {
	SiteName string
	Meta     Meta
}

type RoomPageData struct {
	PageData
	RoomID string
}
