// Talking to Lyrion through the JSON-RPC API that server.js passes along.

export async function rpc ( player, command ) {
	const res = await fetch( "/jsonrpc.js", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify( { id: 1, method: "slim.request", params: [ player || "", command ] } ),
	} )
	if ( !res.ok ) throw new Error( await res.text() )
	return ( await res.json() ).result || {}
}

export function coverUrl ( artworkId, size = 300 ) {
	return artworkId ? `/music/${encodeURIComponent( artworkId )}/cover_${size}x${size}_f.jpg` : "/no-cover.svg"
}

// The whole library is small (about 160 albums), so it loads once and is
// sorted and filtered in the browser. Albums in the "Radio" genre are the
// downloaded radio shows; everything else is a release.
let library

export function loadLibrary () {
	if ( !library ) {
		library = Promise.all( [
			rpc( "", [ "albums", 0, 10000, "tags:lajy" ] ),
			rpc( "", [ "genres", 0, 1000 ] ),
		] ).then( async function ( [ albums, genres ] ) {
			const all = albums.albums_loop || []
			const radio = ( genres.genres_loop || [] ).find( function ( g ) { return g.genre === "Radio" } )
			const radioIds = new Set()
			if ( radio ) {
				const r = await rpc( "", [ "albums", 0, 1000, "genre_id:" + radio.id ] )
				for ( const a of r.albums_loop || [] ) radioIds.add( a.id )
			}
			return {
				releases: all.filter( function ( a ) { return !radioIds.has( a.id ) } ),
				shows: all.filter( function ( a ) { return radioIds.has( a.id ) } ),
			}
		} )
		library.catch( function () { library = undefined } )
	}
	return library
}

// Called after a rescan, so the next page loads the library afresh.
export function resetLibrary () {
	library = undefined
}

export async function findAlbum ( id ) {
	const { releases, shows } = await loadLibrary()
	return releases.concat( shows ).find( function ( a ) { return String( a.id ) === String( id ) } )
}
