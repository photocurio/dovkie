#!/usr/bin/env node
// Dovkie: a small web player for Lyrion Music Server.
//
// Serves the app in public/ for every page URL, so paths like /releases
// survive a reload, and passes Lyrion's API and artwork requests through to
// the server named by LMS. No dependencies: plain Node 18+.
//
//   LMS=http://127.0.0.1:9000 PORT=8080 node server.js

const http = require( "http" )
const fs = require( "fs" )
const path = require( "path" )
const { Readable } = require( "stream" )

const LMS = ( process.env.LMS || "http://127.0.0.1:9000" ).replace( /\/$/, "" )
const PORT = +process.env.PORT || 8080
const PUBLIC = path.join( __dirname, "public" )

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

async function proxy ( req, res ) {
	try {
		const body = req.method === "POST" ? await readBody( req ) : undefined
		const upstream = await fetch( LMS + req.url, {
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
		res.writeHead( 502, { "Content-Type": "text/plain" } )
		res.end( "Can't reach Lyrion at " + LMS + ": " + ( err.cause?.code || err.message ) )
	}
}

function readBody ( req ) {
	return new Promise( function ( resolve, reject ) {
		const chunks = []
		req.on( "data", function ( c ) { chunks.push( c ) } )
		req.on( "end", function () { resolve( Buffer.concat( chunks ) ) } )
		req.on( "error", reject )
	} )
}

function serveFile ( res, file ) {
	fs.readFile( file, function ( err, data ) {
		if ( err ) {
			res.writeHead( 404, { "Content-Type": "text/plain" } )
			return res.end( "Not found" )
		}
		res.writeHead( 200, {
			"Content-Type": TYPES[path.extname( file )] || "application/octet-stream",
			"Cache-Control": "no-cache",
		} )
		res.end( data )
	} )
}

const server = http.createServer( function ( req, res ) {
	const url = new URL( req.url, "http://x" )
	if ( PROXY.test( url.pathname ) ) return proxy( req, res )
	if ( req.method !== "GET" && req.method !== "HEAD" ) {
		res.writeHead( 405 )
		return res.end()
	}
	// A file in public/ if one matches, otherwise the app itself.
	const file = path.join( PUBLIC, path.normalize( decodeURIComponent( url.pathname ) ) )
	if ( file.startsWith( PUBLIC + path.sep ) && path.extname( file ) && fs.existsSync( file ) ) {
		return serveFile( res, file )
	}
	if ( path.extname( url.pathname ) ) {
		res.writeHead( 404, { "Content-Type": "text/plain" } )
		return res.end( "Not found" )
	}
	serveFile( res, path.join( PUBLIC, "index.html" ) )
} )

server.listen( PORT, function () {
	console.log( `Dovkie on http://localhost:${PORT}, using Lyrion at ${LMS}` )
} )
