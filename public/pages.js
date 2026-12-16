// One function per page. Each returns { title, html, bind? }.

import { rpc, coverUrl, loadLibrary, loadGenres, findAlbum, resetLibrary } from "./lms.js"
import { ICONS } from "./icons.js"

export function esc ( s ) {
	return String( s ?? "" ).replace( /[&<>"']/g, function ( c ) {
		return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
	} )
}

function cmdAttr ( cmd ) {
	return `data-cmd="${esc( JSON.stringify( cmd ) )}"`
}

export function clock ( seconds ) {
	seconds = Math.max( 0, Math.floor( seconds || 0 ) )
	const h = Math.floor( seconds / 3600 ), m = Math.floor( seconds / 60 ) % 60, s = seconds % 60
	return ( h ? h + ":" + String( m ).padStart( 2, "0" ) : m ) + ":" + String( s ).padStart( 2, "0" )
}

// "2026-12-09" → "Wed, Dec 9", with the year if it isn't this year's. Returns
// "" for anything that isn't a date. Radio episodes are titled by date.
export function episodeDate ( title ) {
	const m = String( title || "" ).match( /^(\d{4})-(\d\d)-(\d\d)$/ )
	if ( !m ) return ""
	const year = +m[1] === new Date().getFullYear() ? undefined : "numeric"
	return new Date( +m[1], m[2] - 1, +m[3] ).toLocaleDateString( undefined, { weekday: "short", month: "short", day: "numeric", year } )
}

// A time in plain words: "Today at 3:12 PM", "Yesterday at …", "Wed, Dec 9 at …".
function whenText ( seconds ) {
	const date = new Date( seconds * 1000 ), now = new Date()
	const time = date.toLocaleTimeString( undefined, { hour: "numeric", minute: "2-digit" } )
	const yesterday = new Date( now.getFullYear(), now.getMonth(), now.getDate() - 1 )
	let day
	if ( date.toDateString() === now.toDateString() ) day = "Today"
	else if ( date.toDateString() === yesterday.toDateString() ) day = "Yesterday"
	else {
		const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric"
		day = date.toLocaleDateString( undefined, { weekday: "short", month: "short", day: "numeric", year } )
	}
	return `${day} at ${time}`
}

function card ( album, href ) {
	return `<a class="card" href="${href}">
		<img loading="lazy" src="${coverUrl( album.artwork_track_id )}" alt="">
		<span class="title">${esc( album.album )}</span>
		<span class="sub">${esc( album.artist )}${+album.year ? " · " + album.year : ""}</span>
	</a>`
}

function grid ( albums, base = "/release/" ) {
	return `<div class="grid">${albums.map( function ( a ) { return card( a, base + a.id ) } ).join( "" )}</div>`
}

// Home: random releases, six at a time. The shuffle is kept for the visit,
// so coming back from a release shows the same covers.
let shuffled, shown = 6

export async function home () {
	const { releases } = await loadLibrary()
	if ( !shuffled ) {
		shuffled = releases.slice()
		for ( let i = shuffled.length - 1; i > 0; i-- ) {
			const j = Math.floor( Math.random() * ( i + 1 ) );
			[ shuffled[i], shuffled[j] ] = [ shuffled[j], shuffled[i] ]
		}
	}
	return {
		title: "",
		html: `<h1>Random releases</h1>
			<div id="random">${grid( shuffled.slice( 0, shown ) )}</div>
			<p class="more"><button id="more" ${shown >= shuffled.length ? "hidden" : ""}>Load more</button></p>`,
		bind ( el ) {
			el.querySelector( "#more" ).addEventListener( "click", function ( e ) {
				const start = shown
				shown = Math.min( shown + 6, shuffled.length )
				el.querySelector( "#random .grid" ).insertAdjacentHTML( "beforeend",
					shuffled.slice( start, shown ).map( function ( a ) { return card( a, "/release/" + a.id ) } ).join( "" ) )
				e.target.hidden = shown >= shuffled.length
			} )
		},
	}
}

// All releases, sortable by title, artist or year. The sort is in the URL.
const SORTS = {
	title: [ "Title", function ( a, b ) { return cmp( a.album, b.album ) || cmp( a.artist, b.artist ) } ],
	artist: [ "Artist", function ( a, b ) { return cmp( a.artist, b.artist ) || ( +a.year - +b.year ) || cmp( a.album, b.album ) } ],
	year: [ "Year", function ( a, b ) { return ( ( +b.year || 0 ) - ( +a.year || 0 ) ) || cmp( a.artist, b.artist ) || cmp( a.album, b.album ) } ],
	genre: [ "Genre" ], // grouped instead of sorted; see byGenre()
}

// Releases grouped by genre, with the ones that need fixing first: albums
// with no genre, then albums whose tracks disagree. Within a group, by artist.
async function byGenre ( list ) {
	const genres = await loadGenres()
	const groups = new Map()
	function add ( name, album ) {
		if ( !groups.has( name ) ) groups.set( name, [] )
		groups.get( name ).push( album )
	}
	for ( const album of list ) {
		const set = genres.get( String( album.id ) ) || new Set( [ "" ] )
		const named = [ ...set ].filter( Boolean )
		if ( !named.length ) add( "No genre", album )
		else if ( set.size > 1 ) add( "Mixed genres", album )
		else add( named[0], album )
	}
	const first = [ "No genre", "Mixed genres" ].filter( function ( n ) { return groups.has( n ) } )
	const rest = [ ...groups.keys() ].filter( function ( n ) { return !first.includes( n ) } ).sort( cmp )
	return first.concat( rest ).map( function ( name ) {
		const albums = groups.get( name ).sort( SORTS.artist[1] )
		return `<h2 class="group">${esc( name )} <small>${albums.length}</small></h2>${grid( albums )}`
	} ).join( "" )
}

function cmp ( a, b ) {
	// Ignore leading quotes and "The", "A", "An" when sorting.
	const strip = function ( s ) { return String( s || "" ).replace( /^[^\p{L}\p{N}]+/u, "" ).replace( /^(the|a|an) /i, "" ) }
	return strip( a ).localeCompare( strip( b ), undefined, { sensitivity: "base", numeric: true } )
}

export async function releases ( params, query ) {
	const sort = SORTS[query.get( "sort" )] ? query.get( "sort" ) : "title"
	const list = ( await loadLibrary() ).releases.slice()
	const links = Object.entries( SORTS ).map( function ( [ key, [ label ] ] ) {
		return `<a href="/releases?sort=${key}" class="${key === sort ? "active" : ""}">${label}</a>`
	} ).join( "" )
	return {
		title: "Releases",
		html: `<div class="heading"><h1>Releases <small>${list.length}</small></h1>
			<nav class="sort">Sort by ${links}</nav></div>
			${sort === "genre" ? await byGenre( list ) : grid( list.sort( SORTS[sort][1] ) )}`,
	}
}

// One release: cover, details and tracks.
export async function release ( [ id ] ) {
	const [ album, tracks ] = await Promise.all( [
		findAlbum( id ),
		rpc( "", [ "titles", 0, 1000, "album_id:" + id, "sort:tracknum", "tags:dt" ] ),
	] )
	if ( !album ) return { title: "Not found", html: `<p class="empty">That release isn't in the library.</p>` }
	const list = tracks.titles_loop || []
	const total = list.reduce( function ( t, s ) { return t + ( +s.duration || 0 ) }, 0 )
	return {
		title: album.album,
		html: `<section class="album">
			<img class="cover" src="${coverUrl( album.artwork_track_id, 600 )}" alt="">
			<div>
				<h1>${esc( album.album )}</h1>
				<p class="sub">${esc( album.artist )}${+album.year ? " · " + album.year : ""} · ${list.length} tracks · ${clock( total )}</p>
				<p class="actions">
					<button class="primary" ${cmdAttr( [ "playlistcontrol", "cmd:load", "album_id:" + id ] )}>${ICONS.play}Play</button>
					<button ${cmdAttr( [ "playlistcontrol", "cmd:add", "album_id:" + id ] )}>Add to queue</button>
				</p>
			</div>
		</section>
		<ol class="tracks">${list.map( function ( t, i ) {
			return `<li data-track="${t.id}"><button class="row" ${cmdAttr( [ "playlistcontrol", "cmd:load", "album_id:" + id, "play_index:" + i ] )}>
				<span class="num">${esc( t.tracknum || i + 1 )}</span>
				<span class="name">${esc( t.title )}</span>
				<span class="time">${clock( t.duration )}</span>
			</button></li>`
		} ).join( "" )}</ol>`,
	}
}

// Radio: live streams (Lyrion Favorites that aren't library albums), then the
// downloaded shows.
function imageUrl ( src ) {
	if ( !src ) return "/no-cover.svg"
	return /^(https?:|\/)/.test( src ) ? src : "/" + src
}

export async function radio () {
	const [ favs, { shows } ] = await Promise.all( [
		rpc( "", [ "favorites", "items", 0, 200, "want_url:1" ] ),
		loadLibrary(),
	] )
	const live = ( favs.loop_loop || [] ).filter( function ( f ) {
		return f.isaudio && !String( f.url || "" ).startsWith( "db:" ) && !String( f.url || "" ).startsWith( "file:" )
	} )
	return {
		title: "Radio",
		html: `<h1>Live</h1>
			<div class="grid">${live.map( function ( f ) {
				return `<button class="card" ${cmdAttr( [ "favorites", "playlist", "play", "item_id:" + f.id ] )}>
					<img loading="lazy" src="${esc( imageUrl( f.image ) )}" alt="">
					<span class="title">${esc( f.name )}</span>
					<span class="sub">Play live</span>
				</button>`
			} ).join( "" ) || `<p class="empty">No live streams in Lyrion Favorites.</p>`}</div>
			<h1>Shows</h1>
			${grid( shows, "/radio/" )}`,
	}
}

// One radio show: episodes newest first, each with its song list.
export async function show ( [ id ] ) {
	const [ album, tracks ] = await Promise.all( [
		findAlbum( id ),
		rpc( "", [ "titles", 0, 1000, "album_id:" + id, "tags:dw" ] ),
	] )
	if ( !album ) return { title: "Not found", html: `<p class="empty">That show isn't in the library.</p>` }
	const episodes = ( tracks.titles_loop || [] ).sort( function ( a, b ) { return b.title.localeCompare( a.title ) } )
	return {
		title: album.album,
		html: `<section class="album">
			<img class="cover" src="${coverUrl( album.artwork_track_id, 600 )}" alt="">
			<div>
				<h1>${esc( album.album )}</h1>
				<p class="sub">${esc( album.artist )} · ${episodes.length} episodes</p>
			</div>
		</section>
		<ul class="episodes">${episodes.map( function ( ep ) {
			const songs = parseLrc( ep.lyrics ).filter( function ( l ) { return !l.header } )
			const name = episodeDate( ep.title ) || ep.title
			return `<li data-track="${ep.id}">
				<div class="episode">
					<button class="play-episode" aria-label="Play ${esc( name )}" ${cmdAttr( [ "playlistcontrol", "cmd:load", "track_id:" + ep.id ] )}>${ICONS.play}</button>
					<span class="name">${esc( name )}</span>
					<span class="time">${clock( ep.duration )}</span>
				</div>
				${songs.length ? `<details><summary>${songs.length} songs</summary><ol class="songs">${songs.map( function ( s ) {
					return `<li><span class="time">${clock( s.time )}</span> ${esc( s.text )}</li>`
				} ).join( "" )}</ol></details>` : `<p class="sub">No playlist for this episode.</p>`}
			</li>`
		} ).join( "" )}</ul>`,
	}
}

// Radio episodes keep their song list as LRC lyrics: "[118:00]1:58 AM  Artist – Title".
// The first line is a header naming the show and date.
export function parseLrc ( text ) {
	const out = []
	for ( const line of String( text || "" ).split( "\n" ) ) {
		const m = line.match( /^\[(\d+):(\d\d(?:\.\d+)?)\](.*)$/ )
		if ( !m ) continue
		out.push( {
			time: +m[1] * 60 + +m[2],
			text: m[3].replace( /^\d{1,2}:\d\d\s*[AP]M\s+/, "" ).trim(),
			header: out.length === 0 && m[3].includes( " · " ),
		} )
	}
	return out
}

// Admin: library totals and Lyrion's two rescans. While a scan runs, the page
// asks Lyrion for its progress every 1.5 seconds.
async function libraryStats () {
	const [ status, genres ] = await Promise.all( [
		rpc( "", [ "serverstatus", 0, 0 ] ),
		rpc( "", [ "genres", 0, 1000 ] ),
	] )
	const radio = ( genres.genres_loop || [] ).find( function ( g ) { return g.genre === "Radio" } )
	const episodes = radio ? ( await rpc( "", [ "titles", 0, 0, "genre_id:" + radio.id ] ) ).count || 0 : 0
	const last = +status.lastscan ? whenText( +status.lastscan ) : "Never"
	return `<dl class="stats">
		<dt>Albums</dt><dd>${esc( status["info total albums"] )}</dd>
		<dt>Songs</dt><dd>${esc( status["info total songs"] )}</dd>
		<dt>Radio episodes</dt><dd>${esc( episodes )}</dd>
		<dt>Last scan</dt><dd>${esc( last )}</dd>
	</dl>`
}

function progressText ( p ) {
	const steps = String( p.steps || "" ).split( "," ).filter( Boolean )
	const step = steps[ steps.length - 1 ]
	if ( !step ) return "Starting…"
	// Lyrion's internal step names, in plain words.
	const name = /^(directory|discovering|cleanup|playlist)/.test( step ) ? "Looking for changed files"
		: /^(dboptimize|precache|cleanup)/.test( step ) ? "Tidying up the database"
		: /^(plugin|contributor|album|artwork)/i.test( step ) ? "Updating artwork and search"
		: "Reading music files"
	return `${name}, ${Math.round( +p[step] || 0 )}%`
}

export async function admin () {
	return {
		title: "Admin",
		html: `<h1>Library</h1>
			<div id="stats">${await libraryStats()}</div>
			<h1>Rescan</h1>
			<div class="rescan">
				<div>
					<button class="primary" data-scan="rescan">Look for new and changed music</button>
					<p class="sub">Picks up added, changed and deleted files. Use this after adding music.</p>
				</div>
				<div>
					<button data-scan="wipecache">Clear library and rescan everything</button>
					<p class="sub">Rebuilds the library from scratch. Slower, and every album gets a new number, so saved release links stop working.</p>
				</div>
			</div>
			<p id="progress" class="progress" aria-live="polite"></p>`,
		bind ( el ) {
			const buttons = el.querySelectorAll( "[data-scan]" )
			const progress = el.querySelector( "#progress" )
			let polling = false

			function busy ( on ) {
				for ( const b of buttons ) b.disabled = on
			}

			async function poll () {
				if ( polling ) return
				polling = true
				busy( true )
				let wasScanning = false
				while ( el.isConnected ) {
					let p
					try {
						p = await rpc( "", [ "rescanprogress" ] )
					} catch ( err ) {
						progress.textContent = "Can't reach Lyrion: " + err.message
						break
					}
					if ( +p.rescan ) {
						wasScanning = true
						progress.textContent = "Scanning. " + progressText( p )
					} else {
						if ( wasScanning ) {
							resetLibrary()
							shuffled = undefined
							shown = 6
							progress.textContent = p.lastscanfailed ? "Scan failed: " + p.lastscanfailed : "Scan finished."
							el.querySelector( "#stats" ).innerHTML = await libraryStats()
						}
						break
					}
					await new Promise( function ( r ) { setTimeout( r, 1500 ) } )
				}
				busy( false )
				polling = false
			}

			for ( const b of buttons ) {
				b.addEventListener( "click", async function () {
					const cmd = b.dataset.scan
					if ( cmd === "wipecache" && !confirm( "Clear Lyrion's library and rescan everything? Saved release links will stop working." ) ) return
					busy( true )
					progress.textContent = "Starting…"
					try {
						await rpc( "", [ cmd ] )
					} catch ( err ) {
						progress.textContent = "Couldn't start the scan: " + err.message
						busy( false )
						return
					}
					// Give Lyrion a moment to start before the first progress check.
					await new Promise( function ( r ) { setTimeout( r, 1000 ) } )
					poll()
				} )
			}

			poll() // shows progress if a scan is already running
		},
	}
}
