// Icons, drawn on a 24×24 grid in the button's text colour.
function icon ( shapes ) {
	return `<svg viewBox="0 0 24 24" aria-hidden="true">${shapes}</svg>`
}
const ARROW = `<path d="M12 5a8 8 0 1 1-8 8" class="line"/><path d="M12.5 1.5v7L8 5z"/>`
const THIRTY = `<text x="12" y="15.7" text-anchor="middle">30</text>`
export const ICONS = {
	prev: icon( `<path d="M6 6h2v12H6zM19 6v12l-9-6z"/>` ),
	next: icon( `<path d="M16 6h2v12h-2zM5 6v12l9-6z"/>` ),
	back: icon( ARROW + THIRTY ),
	fwd: icon( `<g transform="matrix(-1 0 0 1 24 0)">${ARROW}</g>` + THIRTY ),
	play: icon( `<path d="M8 5v14l11-7z"/>` ),
	pause: icon( `<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>` ),
	close: icon( `<path d="M7 7l10 10M17 7L7 17" class="line"/>` ),
	note: icon( `<path d="M9 5.5l10-2v12.3a2.8 2.8 0 1 1-1.8-2.6V7.4L10.8 8.7v9.1A2.8 2.8 0 1 1 9 15.2z"/>` ),
	speaker: icon( `<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" class="line"/>` ),
}
