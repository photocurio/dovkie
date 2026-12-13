#!/usr/bin/env node
// Dovkie: a small web player for Lyrion Music Server.
//
// Serves the app in public/ for every page URL, so paths like /releases
// survive a reload, and passes Lyrion's API and artwork requests through to
// the server named by LMS. No dependencies: plain Node 18+.
//
//   LMS=http://127.0.0.1:9000 PORT=8080 node server.js
//
// DOVKIE_HOSTS adds names Dovkie answers to, comma-separated. It always
// answers to localhost, dovkie.local, <hostname>.local and its own IP
// addresses; anything else is refused, which stops DNS rebinding tricks.

const http = require( "http" )
const fs = require( "fs" )
const os = require( "os" )
const path = require( "path" )
const { Readable } = require( "stream" )

const LMS = ( process.env.LMS || "http://127.0.0.1:9000" ).replace( /\/$/, "" )
const PORT = +process.env.PORT || 8080
const PUBLIC = path.join( __dirname, "public" )
const MAX_BODY = 1024 * 1024 // API requests are tiny; refuse anything over 1 MB

function allowedHosts () {
	const hosts = new Set( [ "localhost", "127.0.0.1", "::1", "dovkie.local", os.hostname().toLowerCase() + ".local" ] )
	for ( const list of Object.values( os.networkInterfaces() ) ) {
		for ( const a of list || [] ) hosts.add( a.address.toLowerCase() )
	}
	for ( const h of ( process.env.DOVKIE_HOSTS || "" ).split( "," ) ) if ( h.trim() ) hosts.add( h.trim().toLowerCase() )
	return hosts
}

// The host name from a Host header or Origin, without port or brackets.
function hostName ( value ) {
	try {
		return new URL( /^[a-z]+:\/\//i.test( value ) ? value : "http://" + value ).hostname.replace( /^\[|\]$/g, "" ).toLowerCase()
	} catch ( err ) {
		return ""
	}
}

function hostAllowed ( value ) {
	const name = hostName( value )
	// Looked up on each request, so a new IP address (DHCP) just works.
	return !!name && allowedHosts().has( name )
}

// Requests that go to Lyrion: the JSON-RPC API and images.
const PROXY = /^\/(jsonrpc\.js|music\/|imageproxy\/|html\/images\/)/

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".ico": "image/x-icon",
	".webmanifest": "application/manifest+json",
}

function refuse ( res, code, text ) {
	res.writeHead( code, { "Content-Type": "text/plain" } )
	res.end( text )
}

async function proxy ( req, res, url ) {
	// The API takes POSTs; artwork is GET only.
	const api = url.pathname === "/jsonrpc.js"
	if ( api ? req.method !== "POST" : req.method !== "GET" && req.method !== "HEAD" ) return refuse( res, 405, "Method not allowed" )
	if ( api ) {
		// Requiring a JSON content type means a browser won't send a request
		// from another website without asking first (a CORS preflight), which
		// Dovkie never approves. So other websites can't control the players.
		if ( !/^application\/json\b/i.test( req.headers["content-type"] || "" ) ) return refuse( res, 415, "Send JSON" )
		if ( req.headers.origin && !hostAllowed( req.headers.origin ) ) return refuse( res, 403, "Forbidden" )
	}
	try {
		const body = api ? await readBody( req ) : undefined
		const upstream = await fetch( LMS + url.pathname + url.search, {
			method: req.method,
			headers: body ? { "Content-Type": "application/json" } : {},
			body,
		} )
		// fetch() unpacks compressed replies, so Lyrion's content-length (the
		// compressed size) would be wrong here and is left out.
		const headers = {}
		for ( const h of [ "content-type", "cache-control", "last-modified" ] ) {
			const v = upstream.headers.get( h )
			if ( v ) headers[h] = v
		}
		res.writeHead( upstream.status, headers )
		if ( upstream.body ) Readable.fromWeb( upstream.body ).pipe( res )
		else res.end()
	} catch ( err ) {
		if ( err.tooLarge ) {
			res.setHeader( "Connection", "close" )
			return refuse( res, 413, "Request too large" )
		}
		if ( res.headersSent ) return res.destroy()
		refuse( res, 502, "Can't reach Lyrion: " + ( err.cause?.code || err.message ) )
	}
}

function readBody ( req ) {
	return new Promise( function ( resolve, reject ) {
		const chunks = []
		let size = 0
		req.on( "data", function ( c ) {
			size += c.length
			if ( size > MAX_BODY ) {
				req.pause()
				reject( Object.assign( new Error( "too large" ), { tooLarge: true } ) )
			} else chunks.push( c )
		} )
		req.on( "end", function () { resolve( Buffer.concat( chunks ) ) } )
		req.on( "error", reject )
	} )
}

function serveFile ( res, file ) {
	fs.readFile( file, function ( err, data ) {
		if ( err ) return refuse( res, 404, "Not found" )
		res.writeHead( 200, {
			"Content-Type": TYPES[path.extname( file )] || "application/octet-stream",
			"Cache-Control": "no-cache",
		} )
		res.end( data )
	} )
}

const server = http.createServer( function ( req, res ) {
	if ( !hostAllowed( req.headers.host || "" ) ) return refuse( res, 421, "Unknown host name. Add it to DOVKIE_HOSTS." )
	let url, pathname
	try {
		url = new URL( req.url, "http://x" )
		pathname = decodeURIComponent( url.pathname )
	} catch ( err ) {
		return refuse( res, 400, "Bad request" ) // malformed URL or %-encoding
	}
	if ( PROXY.test( url.pathname ) ) return proxy( req, res, url )
	if ( req.method !== "GET" && req.method !== "HEAD" ) return refuse( res, 405, "Method not allowed" )
	// A file in public/ if one matches, otherwise the app itself.
	const file = path.join( PUBLIC, path.normalize( pathname ) )
	if ( file.startsWith( PUBLIC + path.sep ) && path.extname( file ) && fs.existsSync( file ) ) {
		return serveFile( res, file )
	}
	if ( path.extname( url.pathname ) ) return refuse( res, 404, "Not found" )
	serveFile( res, path.join( PUBLIC, "index.html" ) )
} )

server.listen( PORT, function () {
	console.log( `Dovkie on http://localhost:${PORT}, using Lyrion at ${LMS}` )
} )
