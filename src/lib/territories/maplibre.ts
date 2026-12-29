/** MapLibre se carga solo en el navegador, al abrir un mapa. El `import` va DENTRO del `if`: así el empaquetador no mete otra copia (1 MB) en el
 * servidor, que nunca dibuja mapas: el Worker tiene un límite de tamaño y uno más ligero arranca antes. */
export async function loadMapLibre(): Promise<typeof import("maplibre-gl")> {
	if (typeof window !== "undefined") {
		return import("maplibre-gl");
	}
	throw new Error("Los mapas solo se dibujan en el navegador.");
}
