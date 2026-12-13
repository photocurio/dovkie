// One function per page. Each returns { title, html, bind? }.

import { rpc, coverUrl, loadLibrary, findAlbum } from "./lms.js"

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
}

function cmp ( a, b ) {
	// Ignore leading quotes and "The", "A", "An" when sorting.
	const strip = function ( s ) { return String( s || "" ).replace( /^[^\p{L}\p{N}]+/u, "" ).replace( /^(the|a|an) /i, "" ) }
	return strip( a ).localeCompare( strip( b ), undefined, { sensitivity: "base", numeric: true } )
}

export async function releases ( params, query ) {
	const sort = SORTS[query.get( "sort" )] ? query.get( "sort" ) : "title"
	const list = ( await loadLibrary() ).releases.slice().sort( SORTS[sort][1] )
	const links = Object.entries( SORTS ).map( function ( [ key, [ label ] ] ) {
		return `<a href="/releases?sort=${key}" class="${key === sort ? "active" : ""}">${label}</a>`
	} ).join( "" )
	return {
		title: "Releases",
		html: `<div class="heading"><h1>Releases <small>${list.length}</small></h1>
			<nav class="sort">Sort by ${links}</nav></div>${grid( list )}`,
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
					<button class="primary" ${cmdAttr( [ "playlistcontrol", "cmd:load", "album_id:" + id ] )}>Play</button>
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
			return `<li data-track="${ep.id}">
				<div class="episode">
					<button class="primary" ${cmdAttr( [ "playlistcontrol", "cmd:load", "track_id:" + ep.id ] )}>Play</button>
					<span class="name">${esc( ep.title )}</span>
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
