// Enlace de Zoom del botón de Mi Panel. Si trae `pwd`, se abre tal cual (entra sin pedir el código). Si trae `passcode`
// (lo agrega la congregación cuando Zoom no deja meter el código en el enlace), el enlace se abre sin ese parámetro, el
// código se copia al portapapeles para solo pegarlo y, donde se puede (app Android), se abre la app de Zoom ya con el código.

export interface ZoomLink {
	/** Lo que se abre: el enlace sin `passcode`. */
	url: string;
	/** Código de acceso para copiar (solo si vino como `passcode` y el enlace no trae `pwd`). */
	passcode?: string;
	/** Enlace directo a la app de Zoom con el código (`zoomus://…&pwd=`), si se pudo sacar el número de la reunión. */
	appUrl?: string;
}

export function parseZoomLink(raw: string): ZoomLink {
	const trimmed = raw.trim();
	let u: URL;
	try {
		u = new URL(trimmed);
	} catch {
		return { url: trimmed };
	}
	const passcode = u.searchParams.get("passcode")?.trim() || "";
	if (!u.searchParams.has("passcode")) return { url: trimmed };
	u.searchParams.delete("passcode");
	const url = u.toString();
	// Con `pwd` ya entra sin pedir el código: no hace falta copiar nada.
	if (u.searchParams.get("pwd") || !passcode) return { url };
	const meeting = u.pathname.match(/\/(?:j|w|s)\/(\d{9,12})/)?.[1];
	const appUrl = meeting ? `zoomus://zoom.us/join?confno=${meeting}&pwd=${encodeURIComponent(passcode)}` : undefined;
	return { url, passcode, ...(appUrl ? { appUrl } : {}) };
}
