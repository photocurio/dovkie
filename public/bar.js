// The player bar at the bottom of every page: what's playing, transport
// buttons, seek, volume, and the switch between players. It asks Lyrion for
// the selected player's status every 2 seconds. The volume slider is the
// selected player's; Lyrion keeps each player's volume separate, even when
// they're synced.

import { rpc, loadLibrary } from "./lms.js"
import { esc, clock, parseLrc } from "./pages.js"

const bar = document.getElementById( "bar" )
const STORE = "dovkie.player"
let players = [], player = localStorage.getItem( STORE ), status = {}, statusAt = 0
let timer, seeking = false
const volumeHeldUntil = {}, volumeTimers = {}

export async function command ( cmd ) {
	if ( !player ) return
	try {
		await rpc( player, cmd )
	} catch ( err ) {
		console.error( err )
	}
	setTimeout( refresh, 300 )
}

export async function startBar () {
	bar.innerHTML = `
		<a class="now" title="Show this release">
			<img class="art" alt="">
			<div class="meta">
				<div class="track"></div>
				<div class="song"></div>
				<div class="artist"></div>
			</div>
		</a>
		<div class="controls">
			<button data-act="prev" title="Previous track">⏮</button>
			<button data-act="back" title="Back 30 seconds">−30</button>
			<button data-act="toggle" class="play" title="Play/pause">▶</button>
			<button data-act="fwd" title="Forward 30 seconds">+30</button>
			<button data-act="next" title="Next track">⏭</button>
		</div>
		<div class="seek"><span class="pos">0:00</span><input type="range" min="0" max="1" step="1" value="0" aria-label="Position"><span class="dur">0:00</span></div>
		<div class="room">
			<div class="players"></div>
			<div class="volumes"></div>
		</div>`

	bar.addEventListener( "click", function ( e ) {
		const p = e.target.closest( "[data-player]" )
		if ( p ) return selectPlayer( p.dataset.player )
		const act = e.target.closest( "[data-act]" )?.dataset.act
		const now = elapsed()
		if ( act === "prev" ) command( [ "button", "jump_rew" ] )
		if ( act === "next" ) command( [ "playlist", "index", "+1" ] )
		if ( act === "back" ) command( [ "time", Math.max( 0, now - 30 ) ] )
		if ( act === "fwd" ) command( [ "time", now + 30 ] )
		if ( act === "toggle" ) command( status.mode === "play" ? [ "pause", "1" ] : [ "play" ] )
	} )

	const seek = bar.querySelector( ".seek input" )
	seek.addEventListener( "input", function () {
		seeking = true
		bar.querySelector( ".pos" ).textContent = clock( seek.value )
	} )
	seek.addEventListener( "change", function () {
		seeking = false
		command( [ "time", +seek.value ] )
	} )

	// While a volume slider is moving, send at most about five changes a
	// second, and ignore that player's volume in status replies until shortly
	// after it stops, so the slider doesn't jump back.
	bar.addEventListener( "input", function ( e ) {
		const id = e.target.dataset.volPlayer
		if ( !id ) return
		volumeHeldUntil[id] = Date.now() + 1500
		if ( volumeTimers[id] ) return
		volumeTimers[id] = setTimeout( function () {
			volumeTimers[id] = undefined
			rpc( id, [ "mixer", "volume", +e.target.value ] )
		}, 200 )
	} )

	try {
		players = ( await rpc( "", [ "players", 0, 20 ] ) ).players_loop || []
	} catch ( err ) {
		bar.querySelector( ".track" ).textContent = "Can't reach Lyrion"
		return
	}
	if ( !players.some( function ( p ) { return p.playerid === player } ) ) player = players[0]?.playerid
	drawPlayers()
	refresh()
	setInterval( tick, 1000 )
	document.addEventListener( "visibilitychange", function () { if ( !document.hidden ) refresh() } )
}

function selectPlayer ( id ) {
	player = id
	localStorage.setItem( STORE, id )
	drawPlayers()
	refresh()
}

function drawPlayers () {
	bar.querySelector( ".players" ).innerHTML = players.map( function ( p ) {
		return `<button data-player="${esc( p.playerid )}" class="${p.playerid === player ? "active" : ""}">${esc( p.name )}</button>`
	} ).join( "" )
}

async function refresh () {
	clearTimeout( timer )
	timer = setTimeout( refresh, 2000 )
	if ( !player || document.hidden ) return
	const asked = player
	let reply
	try {
		reply = await rpc( asked, [ "status", "-", 1, "tags:aelKdw" ] )
	} catch ( err ) {
		return
	}
	if ( asked !== player ) return // the player was switched while waiting
	status = reply
	statusAt = Date.now()
	draw()
	drawVolume()
}

// One slider, for the selected player.
function drawVolume () {
	const box = bar.querySelector( ".volumes" )
	if ( box.dataset.player !== player ) {
		box.dataset.player = player
		const name = players.find( function ( p ) { return p.playerid === player } )?.name || ""
		box.innerHTML = `<input type="range" min="0" max="100" step="1" data-vol-player="${esc( player )}" aria-label="${esc( name )} volume">`
	}
	if ( Date.now() > ( volumeHeldUntil[player] || 0 ) ) {
		box.firstElementChild.value = Math.abs( +status["mixer volume"] || 0 ) // negative means muted
	}
}

// Where playback is now, counting forward from the last status.
function elapsed () {
	const t = +status.time || 0
	return status.mode === "play" ? t + ( Date.now() - statusAt ) / 1000 : t
}

function tick () {
	if ( status.mode === "play" ) drawTime()
}

function draw () {
	const track = ( status.playlist_loop || [] )[0] || {}
	const title = track.title || ( status.mode ? "Nothing playing" : "" )
	bar.querySelector( ".track" ).textContent = title
	bar.querySelector( ".artist" ).textContent = [ track.artist, track.album ].filter( Boolean ).join( " · " )
	const art = bar.querySelector( ".art" )
	const src = track.id
		? `/music/current/cover_96x96_f.jpg?player=${encodeURIComponent( player )}&id=${track.id}&t=${encodeURIComponent( track.title || "" )}`
		: "/no-cover.svg"
	if ( art.getAttribute( "src" ) !== src ) art.src = src
	linkToAlbum( track.album_id )
	highlightTrack()
	bar.querySelector( ".play" ).textContent = status.mode === "play" ? "⏸" : "▶"
	bar.querySelector( ".play" ).title = status.mode === "play" ? "Pause" : "Play"
	lrc = parseLrc( track.lyrics ).filter( function ( l ) { return !l.header } )
	drawTime()
}

let lrc = []

function drawTime () {
	const dur = +status.duration || 0, now = Math.min( elapsed(), dur || Infinity )
	const seek = bar.querySelector( ".seek input" )
	seek.disabled = !dur || !status.can_seek
	if ( !seeking ) {
		seek.max = Math.max( 1, Math.floor( dur ) )
		seek.value = Math.floor( now )
		bar.querySelector( ".pos" ).textContent = clock( now )
	}
	bar.querySelector( ".dur" ).textContent = dur ? clock( dur ) : ""
	// For radio episodes, the song that's on now, from the LRC song list.
	let song = ""
	for ( const l of lrc ) if ( l.time <= now ) song = l.text
	bar.querySelector( ".song" ).textContent = song
}

// The cover and title link to the playing release, or to the show page for a
// radio episode. Live streams have no album, so no link.
let showIds
async function linkToAlbum ( albumId ) {
	const now = bar.querySelector( ".now" )
	if ( !albumId ) return now.removeAttribute( "href" )
	if ( !showIds ) {
		try {
			showIds = new Set( ( await loadLibrary() ).shows.map( function ( a ) { return String( a.id ) } ) )
		} catch ( err ) {
			return
		}
	}
	now.setAttribute( "href", ( showIds.has( String( albumId ) ) ? "/radio/" : "/release/" ) + albumId )
}

// Marks the playing track wherever the current page lists it.
export function highlightTrack () {
	const id = String( ( ( status.playlist_loop || [] )[0] || {} ).id ?? "" )
	for ( const el of document.querySelectorAll( "[data-track]" ) ) {
		el.classList.toggle( "current", el.dataset.track === id )
	}
}
