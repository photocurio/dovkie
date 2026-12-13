// The genre tagger: a page on this Mac for dragging albums onto genres.
// It edits the files in ~/Documents/Music (the master copy; Syncthing carries
// changes to the Pi). Only listens on this Mac, never on the network.
//
//   node tagger/server.js      then open http://localhost:8090
//
// Settings: MUSIC (the library folder), PORT (default 8090).

const http = require( "http" )
const fs = require( "fs" )
const os = require( "os" )
const path = require( "path" )
const { execFile } = require( "child_process" )

const ROOT = process.env.MUSIC || path.join( os.homedir(), "Documents", "Music" )
const PORT = +process.env.PORT || 8090
const HERE = __dirname
const PUBLIC = path.join( HERE, "public" )
const GENRES = JSON.parse( fs.readFileSync( path.join( HERE, "genres.json" ), "utf8" ) )
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" }

function python ( args, binary ) {
	return new Promise( function ( resolve, reject ) {
		execFile( "python3", [ path.join( HERE, "tags.py" ), ...args ],
			{ maxBuffer: 64 * 1024 * 1024, encoding: binary ? "buffer" : "utf8" },
			function ( err, stdout, stderr ) {
				if ( err ) return reject( new Error( String( stderr ).trim().split( "\n" ).pop() || err.message ) )
				resolve( stdout )
			} )
	} )
}

// The album list, read once and then kept up to date after each change.
let albums
async function loadAlbums () {
	if ( !albums ) albums = python( [ "scan", ROOT ] ).then( JSON.parse )
	albums.catch( function () { albums = undefined } )
	return albums
}

const covers = new Map()

function send ( res, status, body, type = "application/json" ) {
	res.writeHead( status, { "Content-Type": type, "Cache-Control": "no-store" } )
	res.end( type === "application/json" ? JSON.stringify( body ) : body )
}

function readJson ( req ) {
	return new Promise( function ( resolve, reject ) {
		let body = ""
		req.on( "data", function ( c ) {
			body += c
			if ( body.length > 1e6 ) req.destroy()
		} )
		req.on( "end", function () {
			try { resolve( JSON.parse( body ) ) } catch ( e ) { reject( new Error( "Bad JSON" ) ) }
		} )
	} )
}

http.createServer( async function ( req, res ) {
	// This server changes files, so it only answers pages it served itself:
	// no other host name (stops DNS rebinding), no other website's requests.
	const host = String( req.headers.host || "" ).replace( /:\d+$/, "" )
	if ( ![ "localhost", "127.0.0.1", "[::1]" ].includes( host ) ) return send( res, 421, { error: "Unknown host name" } )
	let url
	try {
		url = new URL( req.url, "http://localhost" )
		decodeURIComponent( url.pathname )
	} catch ( e ) {
		return send( res, 400, { error: "Bad request" } )
	}

	try {
		if ( url.pathname === "/api/albums" && req.method === "GET" ) {
			return send( res, 200, { genres: GENRES, albums: await loadAlbums() } )
		}

		if ( url.pathname === "/api/genre" && req.method === "POST" ) {
			const origin = req.headers.origin
			if ( !String( req.headers["content-type"] ).startsWith( "application/json" ) ) return send( res, 415, { error: "Send JSON" } )
			if ( origin && new URL( origin ).hostname !== host ) return send( res, 403, { error: "Wrong origin" } )
			const { genre, dirs } = await readJson( req )
			const list = await loadAlbums()
			const known = new Set( list.map( function ( a ) { return a.dir } ) )
			if ( !GENRES.includes( genre ) ) return send( res, 400, { error: "That genre isn't in genres.json" } )
			if ( !Array.isArray( dirs ) || !dirs.length || !dirs.every( function ( d ) { return known.has( d ) } ) ) {
				return send( res, 400, { error: "Unknown album" } )
			}
			const result = JSON.parse( await python( [ "set", ROOT, genre, ...dirs ] ) )
			const updated = JSON.parse( await python( [ "album", ROOT, ...dirs ] ) )
			const byDir = new Map( updated.map( function ( a ) { return [ a.dir, a ] } ) )
			albums = Promise.resolve( list.map( function ( a ) { return byDir.get( a.dir ) || a } ) )
			return send( res, 200, { tracks: result.tracks, albums: updated } )
		}

		if ( url.pathname === "/cover" && req.method === "GET" ) {
			const dir = url.searchParams.get( "dir" )
			const list = await loadAlbums()
			if ( !list.some( function ( a ) { return a.dir === dir } ) ) return send( res, 404, { error: "Unknown album" } )
			if ( !covers.has( dir ) ) covers.set( dir, python( [ "cover", ROOT, dir ], true ) )
			const img = await covers.get( dir )
			if ( !img.length ) return send( res, 404, { error: "No cover" } )
			const type = img[0] === 0x89 ? "image/png" : img.subarray( 8, 12 ).toString() === "WEBP" ? "image/webp" : "image/jpeg"
			res.writeHead( 200, { "Content-Type": type, "Cache-Control": "max-age=3600" } )
			return res.end( img )
		}

		if ( req.method === "GET" ) {
			const name = url.pathname === "/" ? "index.html" : url.pathname.slice( 1 )
			if ( !/^[\w.-]+$/.test( name ) ) return send( res, 404, { error: "Not found" } )
			const file = path.join( PUBLIC, name )
			return fs.readFile( file, function ( err, data ) {
				if ( err ) return send( res, 404, { error: "Not found" } )
				send( res, 200, data, TYPES[path.extname( file )] || "application/octet-stream" )
			} )
		}

		send( res, 405, { error: "Method not allowed" } )
	} catch ( err ) {
		send( res, 500, { error: err.message } )
	}
} ).listen( PORT, "127.0.0.1", function () {
	console.log( `Tagger on http://localhost:${PORT}, editing ${ROOT}` )
} )
