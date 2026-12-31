// The player bar at the bottom of every page: what's playing, transport
// buttons and seek. It asks Lyrion for the selected player's status every 2
// seconds. The speaker button opens the player panel, which picks the player
// the bar controls and shows that player's volume; Lyrion keeps each player's
// volume separate, even when they're synced. A WiiM player also gets
// EQ preset buttons, which go through Dovkie's server (/api/eq).
// While nothing is playing, the bar can be dismissed. It comes back when playback
// starts, from Dovkie or anywhere else, or with the note button in the header.

import { rpc } from "./lms.js"
import { esc, clock, parseLrc, episodeDate } from "./pages.js"
import { ICONS } from "./icons.js"

const bar = document.getElementById( "bar" )
const showButton = document.getElementById( "show-bar" )
const STORE = "dovkie.player", DISMISSED = "dovkie.dismissed"
let players = [], player = localStorage.getItem( STORE ), status = {}, statusAt = 0
let timer, seeking = false
const VOLUME_STEP = 5
const volumeHeldUntil = {}, volumeTimers = {}, volumeWanted = {}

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
		<a class="now" href="/now" title="Open Now Playing">
			<img class="art" alt="">
			<div class="meta">
				<div class="track"></div>
				<div class="song"></div>
				<div class="artist"></div>
			</div>
		</a>
		<div class="controls">
			<button data-act="prev" title="Previous track" aria-label="Previous track">${ICONS.prev}</button>
			<button data-act="back" title="Back 30 seconds" aria-label="Back 30 seconds">${ICONS.back}</button>
			<button data-act="toggle" class="play" title="Play" aria-label="Play">${ICONS.play}</button>
			<button data-act="fwd" title="Forward 30 seconds" aria-label="Forward 30 seconds">${ICONS.fwd}</button>
			<button data-act="next" title="Next track" aria-label="Next track">${ICONS.next}</button>
		</div>
		<div class="seek"><span class="pos">0:00</span><input type="range" min="0" max="1" step="1" value="0" aria-label="Position"><span class="dur">0:00</span></div>
		<div class="room">
			<button data-act="dismiss" class="dismiss" title="Dismiss player" aria-label="Dismiss player" hidden>${ICONS.close}</button>
			<button data-act="panel" class="room-btn" aria-expanded="false" title="Players and volume"></button>
			<div class="room-panel" hidden></div>
		</div>`
	showButton.innerHTML = ICONS.note
	showButton.addEventListener( "click", function () {
		dismiss( false )
		bar.querySelector( ".play" ).focus()
	} )
	dismiss( !!localStorage.getItem( DISMISSED ) )

	bar.addEventListener( "click", function ( e ) {
		const p = e.target.closest( "[data-player]" )
		if ( p ) return selectPlayer( p.dataset.player )
		const eqButton = e.target.closest( "[data-eq]" )
		if ( eqButton ) return setEq( eqButton.closest( "[data-eq-player]" ).dataset.eqPlayer, eqButton.dataset.eq )
		const act = e.target.closest( "[data-act]" )?.dataset.act
		if ( act === "silence" ) return stepVolume( -100 )
		if ( act === "quieter" ) return stepVolume( -VOLUME_STEP )
		if ( act === "louder" ) return stepVolume( VOLUME_STEP )
		if ( act === "panel" ) return togglePanel()
		if ( act === "dismiss" ) {
			dismiss( true )
			return showButton.focus()
		}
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
		fill( seek )
		bar.querySelector( ".pos" ).textContent = clock( seek.value )
	} )
	seek.addEventListener( "change", function () {
		seeking = false
		command( [ "time", +seek.value ] )
	} )

	bar.addEventListener( "input", function ( e ) {
		if ( e.target.dataset.volPlayer ) sendVolume( e.target )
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
		// composedPath, because picking a player redraws the clicked button.
		if ( !e.composedPath().includes( bar.querySelector( ".room" ) ) ) togglePanel( false )
	} )
}

// Sends a volume slider's value to its player. While the slider is moving, send
// at most about five changes a second, and ignore that player's volume in
// Lyrion's replies until shortly after it stops, so it doesn't jump back.
function sendVolume ( slider ) {
	const id = slider.dataset.volPlayer
	fill( slider )
	volumeWanted[id] = +slider.value
	volumeHeldUntil[id] = Date.now() + 1500
	if ( volumeTimers[id] ) return
	volumeTimers[id] = setTimeout( function () {
		volumeTimers[id] = undefined
		rpc( id, [ "mixer", "volume", volumeWanted[id] ] ).catch( console.error )
	}, 200 )
}

// The slider keeps the result between 0 and 100.
function stepVolume ( change ) {
	const slider = bar.querySelector( "[data-vol-player]" )
	slider.value = +slider.value + change
	sendVolume( slider )
}

// Colours a slider's track up to its handle.
function fill ( slider ) {
	const max = +slider.max || 1
	slider.style.setProperty( "--fill", 100 * slider.value / max + "%" )
}

function panelOpen () {
	return !bar.querySelector( ".room-panel" ).hidden
}

function togglePanel ( open = !panelOpen() ) {
	if ( open === panelOpen() ) return
	bar.querySelector( ".room-panel" ).hidden = !open
	bar.querySelector( ".room-btn" ).setAttribute( "aria-expanded", open )
	if ( open ) {
		refreshVolume()
		refreshEq()
	}
}

// Hides or shows the whole bar. Kept in the browser, so a reload doesn't bring a
// dismissed bar back.
function dismiss ( hide ) {
	if ( hide ) {
		togglePanel( false )
		localStorage.setItem( DISMISSED, "1" )
	} else {
		localStorage.removeItem( DISMISSED )
	}
	bar.hidden = hide
	showButton.hidden = !hide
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
	const p = selected()
	if ( !panelOpen() || !p || !isWiim( p ) ) return
	try {
		drawEq( p.playerid, await eqRequest( {}, "?player=" + encodeURIComponent( p.playerid ) ) )
	} catch ( err ) {
		drawEq( p.playerid, null )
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

function selected () {
	return players.find( function ( p ) { return p.playerid === player } )
}

// The speaker button names the selected player. The panel has a button for each
// player, then the selected one's volume, and its EQ if it's a WiiM. The volume
// stays disabled until Lyrion reports it, so a step never starts from a guess.
function drawPlayers () {
	const p = selected(), name = p?.name || "Players"
	const button = bar.querySelector( ".room-btn" )
	button.innerHTML = `${ICONS.speaker}<span>${esc( name )}</span>`
	button.setAttribute( "aria-label", "Players and volume: " + name )
	if ( !p ) return
	bar.querySelector( ".room-panel" ).innerHTML = `
		<div class="players">${players.map( function ( q ) {
			return `<button data-player="${esc( q.playerid )}" class="${q === p ? "active" : ""}" aria-pressed="${q === p}">${esc( q.name )}</button>`
		} ).join( "" )}</div>
		<fieldset class="volume" disabled>
			<button data-act="silence" title="Silence" aria-label="Silence ${esc( name )}">0</button>
			<button data-act="quieter" title="Volume down" aria-label="Volume down">−</button>
			<input type="range" min="0" max="100" step="1" value="0" data-vol-player="${esc( p.playerid )}" aria-label="${esc( name )} volume">
			<button data-act="louder" title="Volume up" aria-label="Volume up">+</button>
		</fieldset>
		${isWiim( p ) ? `<div class="eq" data-eq-player="${esc( p.playerid )}">
			<span class="eq-label">EQ</span>
			<span class="eq-buttons"></span>
			<span class="eq-note"></span>
		</div>` : ""}`
	refreshVolume()
	refreshEq()
}

async function refresh () {
	clearTimeout( timer )
	timer = setTimeout( refresh, 2000 )
	if ( !player || document.hidden ) return
	const asked = player
	let reply
	try {
		reply = await rpc( asked, [ "status", "-", 1, "tags:aelKdwgty" ] )
	} catch ( err ) {
		return
	}
	if ( asked !== player ) return // the player was switched while waiting
	status = reply
	statusAt = Date.now()
	draw()
	refreshVolume()
}

// While the panel is open, read the selected player's volume. Lyrion reports a
// muted player's volume as negative.
async function refreshVolume () {
	if ( !panelOpen() || !player ) return
	const id = player
	let volume
	try {
		volume = ( await rpc( id, [ "mixer", "volume", "?" ] ) )._volume
	} catch ( err ) {
		return
	}
	const slider = bar.querySelector( `[data-vol-player="${CSS.escape( id )}"]` )
	if ( !slider ) return // the player was switched while waiting
	if ( Date.now() > ( volumeHeldUntil[id] || 0 ) ) slider.value = Math.abs( +volume || 0 )
	else slider.value = volumeWanted[id]
	fill( slider )
	slider.closest( "fieldset" ).disabled = false
}

// Where playback is now, counting forward from the last status.
function elapsed () {
	const t = +status.time || 0
	return status.mode === "play" ? t + ( Date.now() - statusAt ) / 1000 : t
}

// The selected player's track, for the Now Playing page. Not ready until
// Lyrion has answered once.
export function nowPlaying () {
	return { ready: !!status.mode, track: ( status.playlist_loop || [] )[0] || {}, time: elapsed() }
}

export function artUrl ( track, size ) {
	return track.id
		? `/music/current/cover_${size}x${size}_f.jpg?player=${encodeURIComponent( player )}&id=${track.id}&t=${encodeURIComponent( track.title || "" )}`
		: "/no-cover.svg"
}

function tick () {
	if ( status.mode === "play" ) drawTime()
}

function draw () {
	const playing = status.mode === "play"
	if ( playing && bar.hidden ) dismiss( false )
	bar.querySelector( ".dismiss" ).hidden = playing
	const track = ( status.playlist_loop || [] )[0] || {}
	// A radio episode's title is only its date, so show the show's name first.
	const date = track.album && episodeDate( track.title )
	bar.querySelector( ".track" ).textContent = date ? track.album : track.title || ( status.mode ? "Nothing playing" : "" )
	bar.querySelector( ".artist" ).textContent = date || [ track.artist, track.album ].filter( Boolean ).join( " · " )
	const art = bar.querySelector( ".art" )
	const src = artUrl( track, 96 )
	if ( art.getAttribute( "src" ) !== src ) art.src = src
	highlightTrack()
	const play = bar.querySelector( ".play" ), label = status.mode === "play" ? "Pause" : "Play"
	if ( play.title !== label ) {
		play.innerHTML = label === "Pause" ? ICONS.pause : ICONS.play
		play.title = label
		play.setAttribute( "aria-label", label )
	}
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
		fill( seek )
		bar.querySelector( ".pos" ).textContent = clock( now )
	}
	bar.querySelector( ".dur" ).textContent = dur ? clock( dur ) : ""
	// For radio episodes, the song that's on now, from the LRC song list.
	let song = ""
	for ( const l of lrc ) if ( l.time <= now ) song = l.text
	bar.querySelector( ".song" ).textContent = song
}

// Marks the playing track wherever the current page lists it.
export function highlightTrack () {
	const id = String( ( ( status.playlist_loop || [] )[0] || {} ).id ?? "" )
	for ( const el of document.querySelectorAll( "[data-track]" ) ) {
		el.classList.toggle( "current", el.dataset.track === id )
	}
}
