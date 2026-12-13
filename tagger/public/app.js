// The genre tagger page. Albums come from /api/albums; dropping them on a
// genre (or selecting them and clicking a genre) posts to /api/genre, which
// writes the genre into every track of those albums.

let GENRES = []
let albums = []
const selected = new Set()
let dragged = []
let saving = false

const zones = document.getElementById( "genres" )
const list = document.getElementById( "albums" )
const status = document.getElementById( "status" )

function esc ( s ) {
	return String( s ?? "" ).replace( /[&<>"']/g, function ( c ) {
		return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
	} )
}

function cmp ( a, b ) {
	const strip = function ( s ) { return String( s || "" ).replace( /^[^\p{L}\p{N}]+/u, "" ).replace( /^(the|a|an) /i, "" ) }
	return strip( a ).localeCompare( strip( b ), undefined, { sensitivity: "base", numeric: true } )
}

// Which heading an album goes under. Problems first, then your genres.
const NONE = "No genre", MIXED = "Mixed genres", OTHER = "Not in your list"
const HINTS = {
	[NONE]: "no genre on any track",
	[MIXED]: "tracks disagree",
	[OTHER]: "a genre that isn't in genres.json",
}

function groupOf ( album ) {
	const named = album.genres.filter( Boolean )
	if ( !named.length ) return NONE
	if ( album.genres.length > 1 ) return MIXED
	return GENRES.includes( named[0] ) ? named[0] : OTHER
}

function card ( a ) {
	const g = groupOf( a )
	const note = g === MIXED ? a.genres.map( function ( x ) { return x || "none" } ).join( " / " )
		: g === OTHER ? a.genres[0] : ""
	return `<div class="card${selected.has( a.dir ) ? " selected" : ""}" draggable="true" data-dir="${esc( a.dir )}">
		<img loading="lazy" src="/cover?dir=${encodeURIComponent( a.dir )}" alt="">
		<span class="title">${esc( a.album )}</span>
		<button class="artist" data-artist="${esc( a.artist )}">${esc( a.artist )}${a.year ? " · " + esc( a.year ) : ""}</button>
		${note ? `<span class="genre">${esc( note )}</span>` : ""}
	</div>`
}

function render () {
	const groups = new Map()
	for ( const name of [ NONE, MIXED, OTHER, ...GENRES ] ) groups.set( name, [] )
	for ( const a of albums ) groups.get( groupOf( a ) ).push( a )

	list.innerHTML = [ ...groups ].filter( function ( [ , items ] ) { return items.length } ).map( function ( [ name, items ] ) {
		items.sort( function ( a, b ) { return cmp( a.artist, b.artist ) || cmp( a.year, b.year ) || cmp( a.album, b.album ) } )
		return `<h2>${esc( name )} <small>${items.length}</small>${HINTS[name] ? `<span class="hint">${HINTS[name]}</span>` : ""}</h2>
			<div class="grid">${items.map( card ).join( "" )}</div>`
	} ).join( "" )

	zones.innerHTML = `<p class="label">Genres</p>` + GENRES.map( function ( g ) {
		return `<button class="zone" data-genre="${esc( g )}" ${saving ? "disabled" : ""}>
			<span>${esc( g )}</span><small>${groups.get( g ).length}</small></button>`
	} ).join( "" ) + `<p class="selection">${selected.size
		? `${selected.size} selected · <button id="clear">Clear</button>`
		: "Nothing selected"}</p>`
}

async function apply ( genre, dirs ) {
	if ( saving || !dirs.length ) return
	saving = true
	const n = dirs.length + ( dirs.length === 1 ? " album" : " albums" )
	status.textContent = `Setting ${genre} on ${n}…`
	render()
	try {
		const res = await fetch( "/api/genre", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify( { genre, dirs } ),
		} )
		const body = await res.json()
		if ( !res.ok ) throw new Error( body.error || res.statusText )
		const byDir = new Map( body.albums.map( function ( a ) { return [ a.dir, a ] } ) )
		albums = albums.map( function ( a ) { return byDir.get( a.dir ) || a } )
		selected.clear()
		status.textContent = `Set ${genre} on ${n} (${body.tracks} tracks).`
	} catch ( err ) {
		status.textContent = "Couldn't save: " + err.message
	}
	saving = false
	render()
}

// Selecting: click a card to toggle it; click an artist to select all of
// their albums (or clear them, if they're all selected already).
list.addEventListener( "click", function ( e ) {
	const artist = e.target.closest( "[data-artist]" )
	if ( artist ) {
		const dirs = albums.filter( function ( a ) { return a.artist === artist.dataset.artist } ).map( function ( a ) { return a.dir } )
		const all = dirs.every( function ( d ) { return selected.has( d ) } )
		for ( const d of dirs ) all ? selected.delete( d ) : selected.add( d )
		return render()
	}
	const c = e.target.closest( ".card" )
	if ( !c ) return
	selected.has( c.dataset.dir ) ? selected.delete( c.dataset.dir ) : selected.add( c.dataset.dir )
	render()
} )

zones.addEventListener( "click", function ( e ) {
	if ( e.target.closest( "#clear" ) ) {
		selected.clear()
		return render()
	}
	const z = e.target.closest( ".zone" )
	if ( z ) apply( z.dataset.genre, [ ...selected ] )
} )

// Dragging: a selected card drags the whole selection; any other card
// drags just itself.
list.addEventListener( "dragstart", function ( e ) {
	const c = e.target.closest( ".card" )
	if ( !c ) return
	dragged = selected.has( c.dataset.dir ) ? [ ...selected ] : [ c.dataset.dir ]
	e.dataTransfer.setData( "text/plain", dragged.join( "\n" ) )
	e.dataTransfer.effectAllowed = "move"
	for ( const d of dragged ) list.querySelector( `.card[data-dir="${CSS.escape( d )}"]` )?.classList.add( "dragging" )
} )
list.addEventListener( "dragend", function () {
	for ( const c of list.querySelectorAll( ".dragging" ) ) c.classList.remove( "dragging" )
} )
zones.addEventListener( "dragover", function ( e ) {
	const z = e.target.closest( ".zone" )
	if ( !z || saving ) return
	e.preventDefault()
	z.classList.add( "over" )
} )
zones.addEventListener( "dragleave", function ( e ) {
	e.target.closest( ".zone" )?.classList.remove( "over" )
} )
zones.addEventListener( "drop", function ( e ) {
	const z = e.target.closest( ".zone" )
	if ( !z ) return
	e.preventDefault()
	z.classList.remove( "over" )
	apply( z.dataset.genre, dragged )
} )

// Albums without a cover show a plain square.
document.addEventListener( "error", function ( e ) {
	if ( e.target.tagName === "IMG" ) e.target.replaceWith( Object.assign( document.createElement( "div" ), { className: "noimg" } ) )
}, true )

async function start () {
	try {
		const res = await fetch( "/api/albums" )
		const body = await res.json()
		if ( !res.ok ) throw new Error( body.error || res.statusText )
		GENRES = body.genres
		albums = body.albums
		render()
	} catch ( err ) {
		list.innerHTML = `<p class="sub">Couldn't read your library: ${esc( err.message )}</p>`
	}
}

start()
