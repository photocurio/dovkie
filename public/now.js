// Now Playing: the selected player's track, large, with its lyrics. The player
// bar already asks Lyrion for the status, so this page reads it from there and
// redraws when the track changes.

import { rpc, loadLibrary } from "./lms.js"
import { esc, clock, parseLrc, episodeDate } from "./pages.js"
import { nowPlaying, artUrl } from "./bar.js"

export async function now () {
	return {
		title: "Now Playing",
		html: `<section class="now-page"></section>`,
		bind ( el ) {
			const box = el.querySelector( ".now-page" )
			let drawn

			function update () {
				if ( !box.isConnected ) return clearInterval( timer ) // left the page
				const { ready, track, time } = nowPlaying()
				if ( !ready ) return
				const key = trackKey( track )
				if ( key !== drawn ) {
					drawn = key
					draw( box, track, function () { return box.isConnected && drawn === key } )
				}
				markLine( box, time )
			}
			const timer = setInterval( update, 500 )
			update()
		},
	}
}

// Live streams keep one id while their title changes, so the title counts too.
function trackKey ( track ) {
	return JSON.stringify( [ track.id, track.artist, track.title ] )
}

async function draw ( box, track, isCurrent ) {
	if ( track.id === undefined ) {
		document.title = "Now Playing · Dovkie"
		box.innerHTML = `<p class="empty">Nothing playing.</p>`
		return
	}
	// A radio episode's title is only its date, so show the show's name first.
	const date = track.album && episodeDate( track.title )
	const title = date ? track.album : track.title
	const facts = [
		+track.year ? track.year : "",
		track.genre === "No Genre" ? "" : track.genre,
		+track.tracknum ? "Track " + +track.tracknum : "",
	].filter( Boolean ).join( " · " )
	document.title = title + " · Dovkie"
	box.innerHTML = `
		<div class="now-info">
			<img class="cover" src="${esc( artUrl( track, 600 ) )}" alt="">
			<div>
				<h1>${esc( title )}</h1>
				<p class="now-artist">${esc( date || track.artist )}</p>
				${track.album && !date ? `<p><a class="now-album">${esc( track.album )}</a></p>` : ""}
				${facts ? `<p class="sub">${esc( facts )}</p>` : ""}
				${date ? `<p><a class="now-album">All episodes</a></p>` : ""}
			</div>
		</div>
		<div class="lyrics"><p class="empty">Looking for lyrics…</p></div>`

	const isShow = await linkAlbum( box, track, isCurrent )
	if ( !isCurrent() ) return
	const html = await lyricsHtml( track, isShow )
	if ( isCurrent() ) box.querySelector( ".lyrics" ).innerHTML = html
}

// Links the album to its release or show page. Returns whether it's a show.
async function linkAlbum ( box, track, isCurrent ) {
	if ( !track.album_id ) return false
	let isShow
	try {
		isShow = ( await loadLibrary() ).shows.some( function ( a ) { return String( a.id ) === String( track.album_id ) } )
	} catch ( err ) {
		return false
	}
	if ( isCurrent() ) box.querySelector( ".now-album" )?.setAttribute( "href", ( isShow ? "/radio/" : "/release/" ) + track.album_id )
	return isShow
}

async function lyricsHtml ( track, isShow ) {
	const own = String( track.lyrics || "" ).replace( /\r\n?/g, "\n" ).trim()
	const lines = parseLrc( own ).filter( function ( l ) { return !l.header } )
	if ( lines.length ) {
		return `<h2>${isShow ? "Songs" : "Lyrics"}</h2><ol class="timed">${lines.map( function ( l ) {
			return `<li data-time="${l.time}">${isShow ? `<span class="time">${clock( l.time )}</span> ` : ""}${esc( l.text )}</li>`
		} ).join( "" )}</ol>`
	}
	if ( isShow ) return `<p class="empty">No playlist for this episode.</p>`
	if ( own ) return `<h2>Lyrics</h2><p class="words">${esc( own )}</p>`
	try {
		const found = await findLyrics( track )
		return found
			? `<h2>Lyrics</h2><p class="words">${esc( found )}</p><p class="sub">Found by Lyrion's Music and Artist Information plugin.</p>`
			: `<p class="empty">No lyrics found.</p>`
	} catch ( err ) {
		return `<p class="empty">Couldn't load lyrics: ${esc( err.message )}</p>`
	}
}

// Lyrics for tracks with none in their tags, from the Music and Artist
// Information plugin, which looks them up online. Lyrion drops the connection on
// a command it doesn't know, so this asks whether it has the plugin first. Kept
// for the visit, as a lookup takes a second or two.
const lookups = new Map()

function findLyrics ( track ) {
	const live = !track.album_id
	if ( live && !( track.artist && track.title ) ) return ""
	const key = trackKey( track )
	if ( !lookups.has( key ) ) {
		const which = live ? [ "artist:" + track.artist, "title:" + track.title ] : [ "track_id:" + track.id ]
		const lookup = rpc( "", [ "can", "musicartistinfo", "lyrics", "?" ] ).then( async function ( r ) {
			return +r._can ? tidy( ( await rpc( "", [ "musicartistinfo", "lyrics", ...which ] ) ).lyrics ) : ""
		} )
		lookup.catch( function () { lookups.delete( key ) } )
		lookups.set( key, lookup )
	}
	return lookups.get( key )
}

// Some sources start with "2 Contributors", then "<title> Lyrics" underlined.
function tidy ( text ) {
	return String( text || "" ).replace( /\r\n?/g, "\n" ).replace( /^\s*\d+ Contributors?\s*\n[\s\S]*? Lyrics\n-+\n/, "" ).trim()
}

// Marks the line, or the radio episode's song, that's on now.
function markLine ( box, time ) {
	let current
	const lines = box.querySelectorAll( "[data-time]" )
	for ( const l of lines ) if ( +l.dataset.time <= time ) current = l
	for ( const l of lines ) l.classList.toggle( "current", l === current )
}
