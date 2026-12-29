// The router: each URL path maps to a page function that returns
// { title, html, bind }. Internal links change the URL with pushState, so the
// page is never reloaded but every page can be bookmarked or reloaded.

import { home, releases, release, radio, show, admin, esc } from "./pages.js"
import { now } from "./now.js"
import { startBar, command, highlightTrack } from "./bar.js"

const routes = [
	[ /^\/$/, home ],
	[ /^\/releases\/?$/, releases ],
	[ /^\/release\/(\d+)\/?$/, release ],
	[ /^\/radio\/?$/, radio ],
	[ /^\/radio\/(\d+)\/?$/, show ],
	[ /^\/now\/?$/, now ],
	[ /^\/admin\/?$/, admin ],
]

const page = document.getElementById( "page" )
let renderCount = 0

async function render () {
	const n = ++renderCount
	const url = new URL( location.href )
	const match = routes.map( function ( [ re, fn ] ) { return [ url.pathname.match( re ), fn ] } )
		.find( function ( [ m ] ) { return m } )
	let result
	try {
		result = match
			? await match[1]( match[0].slice( 1 ), url.searchParams )
			: { title: "Not found", html: `<p class="empty">There's no page at ${esc( url.pathname )}.</p>` }
	} catch ( err ) {
		result = { title: "Error", html: `<p class="empty">Couldn't load this page: ${esc( err.message )}</p>` }
	}
	if ( n !== renderCount ) return // a newer navigation has started
	page.innerHTML = result.html
	document.title = result.title ? result.title + " · Dovkie" : "Dovkie"
	if ( result.bind ) result.bind( page )
	highlightTrack()
	// A single release (/release/…) belongs under Releases.
	const section = url.pathname.replace( /^\/release\//, "/releases/" )
	for ( const a of document.querySelectorAll( "header nav a" ) ) {
		a.classList.toggle( "active", section.startsWith( a.getAttribute( "href" ) ) )
	}
}

export function navigate ( href ) {
	history.pushState( null, "", href )
	window.scrollTo( 0, 0 )
	render()
}

document.addEventListener( "click", function ( e ) {
	// Buttons that send a command to the selected player.
	const btn = e.target.closest( "[data-cmd]" )
	if ( btn ) {
		e.preventDefault()
		return command( JSON.parse( btn.dataset.cmd ) )
	}
	// Internal links: change the URL without reloading.
	const a = e.target.closest( "a[href^='/']" )
	if ( !a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 ) return
	e.preventDefault()
	if ( a.getAttribute( "href" ) !== location.pathname + location.search ) navigate( a.getAttribute( "href" ) )
} )

window.addEventListener( "popstate", render )

render()
startBar()
