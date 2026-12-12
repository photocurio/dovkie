// The player bar at the bottom of every page: what's playing, transport
// buttons, seek, volume, and the switch between players. It asks Lyrion for
// the selected player's status every 2 seconds. When players are synced,
// each one in the group gets its own volume slider, since Lyrion keeps their
// volumes separate.

import { rpc } from "./lms.js"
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
		<div class="now">
			<img class="art" alt="">
			<div class="meta">
				<div class="track"></div>
				<div class="song"></div>
				<div class="artist"></div>
			</div>
		</div>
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
		reply = await rpc( asked, [ "status", "-", 1, "tags:alKdw" ] )
	} catch ( err ) {
		return
	}
	// The players synced with this one, and their volumes.
	const group = [ asked ]
	for ( const id of [ reply.sync_master, ...String( reply.sync_slaves || "" ).split( "," ) ] ) {
		if ( id && !group.includes( id ) ) group.push( id )
	}
	const volumes = { [asked]: reply["mixer volume"] }
	await Promise.all( group.slice( 1 ).map( async function ( id ) {
		try {
			volumes[id] = ( await rpc( id, [ "mixer", "volume", "?" ] ) )._volume
		} catch ( err ) {}
	} ) )
	if ( asked !== player ) return // the player was switched while waiting
	status = reply
	statusAt = Date.now()
	draw()
	drawVolumes( group, volumes )
}

function drawVolumes ( group, volumes ) {
	const box = bar.querySelector( ".volumes" )
	const key = group.join( " " )
	if ( box.dataset.group !== key ) {
		box.dataset.group = key
		box.innerHTML = group.map( function ( id ) {
			const name = players.find( function ( p ) { return p.playerid === id } )?.name || id
			return `<label class="vol">${group.length > 1 ? `<span>${esc( name )}</span>` : ""}
				<input type="range" min="0" max="100" step="1" data-vol-player="${esc( id )}" aria-label="${esc( name )} volume">
			</label>`
		} ).join( "" )
	}
	for ( const input of box.querySelectorAll( "[data-vol-player]" ) ) {
		const id = input.dataset.volPlayer
		if ( volumes[id] !== undefined && Date.now() > ( volumeHeldUntil[id] || 0 ) ) {
			input.value = Math.abs( +volumes[id] || 0 ) // negative means muted
		}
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
	bar.querySelector( ".play" ).textContent = status.mode === "play" ? "⏸" : "▶"
	bar.querySelector( ".play" ).title = status.mode === "play" ? "Pause" : "Play"
	const synced = status.sync_master || status.sync_slaves
	bar.classList.toggle( "synced", !!synced )
	bar.querySelector( ".players" ).title = synced ? "These players are synced" : ""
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
