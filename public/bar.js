// The player bar at the bottom of every page: what's playing, transport
// buttons and seek. It asks Lyrion for the selected player's status every 2
// seconds. The speaker button opens the player panel, which picks the player
// the bar controls and has a volume slider for each player; Lyrion keeps each
// player's volume separate, even when they're synced. WiiM players also get
// EQ preset buttons, which go through Dovkie's server (/api/eq).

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
			<button data-act="panel" class="room-btn" aria-expanded="false" title="Players and volume"></button>
			<div class="room-panel" hidden></div>
		</div>`

	bar.addEventListener( "click", function ( e ) {
		const p = e.target.closest( "[data-player]" )
		if ( p ) return selectPlayer( p.dataset.player )
		const eqButton = e.target.closest( "[data-eq]" )
		if ( eqButton ) return setEq( eqButton.closest( "[data-eq-player]" ).dataset.eqPlayer, eqButton.dataset.eq )
		const act = e.target.closest( "[data-act]" )?.dataset.act
		if ( act === "panel" ) return togglePanel()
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

	// Close the panel with Escape or a click anywhere outside it.
	document.addEventListener( "keydown", function ( e ) { if ( e.key === "Escape" ) togglePanel( false ) } )
	document.addEventListener( "click", function ( e ) {
		if ( !e.target.closest( ".room" ) ) togglePanel( false )
	} )
}

function panelOpen () {
	return !bar.querySelector( ".room-panel" ).hidden
}

function togglePanel ( open = !panelOpen() ) {
	if ( open === panelOpen() ) return
	bar.querySelector( ".room-panel" ).hidden = !open
	bar.querySelector( ".room-btn" ).setAttribute( "aria-expanded", open )
	if ( open ) {
		refreshVolumes()
		refreshEq()
	}
}

function isWiim ( p ) {
	return /wiim/i.test( p.modelname || "" )
}

async function eqRequest ( options, query = "" ) {
	const res = await fetch( "/api/eq" + query, options )
	if ( !res.ok ) throw new Error( await res.text() )
	return res.json()
}

// Draws the buttons from the server's list of presets, and marks the active one.
function drawEq ( id, state, busy ) {
	const box = bar.querySelector( `[data-eq-player="${CSS.escape( id )}"]` )
	if ( !box ) return
	if ( state?.presets ) {
		box.querySelector( ".eq-buttons" ).innerHTML = state.presets.map( function ( label ) {
			return `<button data-eq="${esc( label )}">${esc( label )}</button>`
		} ).join( "" )
	}
	for ( const b of box.querySelectorAll( "[data-eq]" ) ) {
		b.classList.toggle( "active", b.dataset.eq === state?.preset )
		b.disabled = !!busy
	}
	box.querySelector( ".eq-note" ).textContent = state ? ( state.preset ? "" : state.name ) : "Can't reach the player"
}

async function refreshEq () {
	for ( const p of players.filter( isWiim ) ) {
		try {
			drawEq( p.playerid, await eqRequest( {}, "?player=" + encodeURIComponent( p.playerid ) ) )
		} catch ( err ) {
			drawEq( p.playerid, null )
		}
	}
}

async function setEq ( id, preset ) {
	drawEq( id, { preset }, true )
	try {
		drawEq( id, await eqRequest( {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify( { player: id, preset } ),
		} ) )
	} catch ( err ) {
		console.error( err )
		drawEq( id, null )
	}
}

function selectPlayer ( id ) {
	player = id
	localStorage.setItem( STORE, id )
	drawPlayers()
	refresh()
}

// The speaker button names the selected player; the panel has one row per
// player: its name (click to control it from the bar) and its volume.
function drawPlayers () {
	const name = players.find( function ( p ) { return p.playerid === player } )?.name || "Players"
	bar.querySelector( ".room-btn" ).innerHTML = `<span aria-hidden="true">🔈</span> ${esc( name )}`
	bar.querySelector( ".room-panel" ).innerHTML = players.map( function ( p ) {
		const eq = isWiim( p ) ? `<div class="eq" data-eq-player="${esc( p.playerid )}">
			<span class="eq-label">EQ</span>
			<span class="eq-buttons"></span>
			<span class="eq-note"></span>
		</div>` : ""
		return `<div class="room-row">
			<button data-player="${esc( p.playerid )}" class="${p.playerid === player ? "active" : ""}" title="Control ${esc( p.name )} from the bar">${esc( p.name )}</button>
			<input type="range" min="0" max="100" step="1" data-vol-player="${esc( p.playerid )}" aria-label="${esc( p.name )} volume">
			${eq}
		</div>`
	} ).join( "" )
	refreshVolumes()
	refreshEq()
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
	refreshVolumes()
}

// While the panel is open, read every player's volume. Lyrion reports a muted
// player's volume as negative.
async function refreshVolumes () {
	if ( !panelOpen() ) return
	for ( const p of players ) {
		const id = p.playerid
		let volume
		try {
			volume = ( await rpc( id, [ "mixer", "volume", "?" ] ) )._volume
		} catch ( err ) {
			continue
		}
		const slider = bar.querySelector( `[data-vol-player="${CSS.escape( id )}"]` )
		if ( slider && Date.now() > ( volumeHeldUntil[id] || 0 ) ) slider.value = Math.abs( +volume || 0 )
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
