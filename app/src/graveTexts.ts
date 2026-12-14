/**
 * Persoenliche Grab-Texte je Tierart (Schluessel = Spezies wie in den Metadaten, nach prettyDe mit Umlauten).
 * {n} wird durch den Namen des Pets ersetzt.
 */
const GRAVE_TEXTS: Record<string, string> = {
  Katze: "{n} hat sich ein letztes Mal eingerollt. Kein Schnurren mehr am Morgen, kein leises Tapsen durchs Haus – nur noch ein warmer Platz, der langsam kalt wird.",
  Fuchs: "{n} wartete jeden Abend am Waldrand, ob du nicht doch noch kommst. Irgendwann ist der schlaue kleine Fuchs einfach nicht mehr aufgestanden.",
  Hase: "{n} hat bis zuletzt die Ohren gespitzt, ob deine Schritte zu hören sind. Jetzt hoppelt es nur noch über die Wiesen deiner Erinnerung.",
  Bär: "{n} hat sich in seine Höhle gelegt, um auf dich zu warten – und ist in einen Winterschlaf gefallen, aus dem es nicht mehr erwacht.",
  Frosch: "Der Teich ist still geworden. {n} quakt nicht mehr in der Dämmerung und springt dir nie wieder fröhlich entgegen.",
  Drache: "Selbst das stärkste Feuer erlischt, wenn niemand es nährt. {n}s Flamme ist verglüht – und mit ihr der Mut, mit dem es dich beschützen wollte.",
  Giraffe: "{n} hat den langen Hals jeden Tag nach dir ausgestreckt, so weit es ging. Am Ende reichte er nicht mehr bis zu dir.",
  Elefant: "Man sagt, Elefanten vergessen nie. {n} hat dich nie vergessen – bis zum letzten Atemzug hat es an dich gedacht.",
  Nashorn: "So stark {n} auch war, gegen die Einsamkeit kam sein Horn nicht an. Jetzt ruht der sanfte Riese still im Gras.",
  Krokodil: "{n} lag lange am Ufer in der Sonne und hat gegrinst, als würdest du gleich auftauchen. Irgendwann hat es aufgehört zu warten.",
  Pinguin: "{n} stand tapfer in der Kälte und hielt Ausschau nach dir. Nun watschelt es nur noch in deinen Träumen übers Eis.",
  Eule: "{n} hat Nacht für Nacht wach gesessen und nach dir gerufen. Jetzt sind seine grossen Augen für immer geschlossen.",
  Schildkröte: "{n} war geduldig wie keine andere – sie hätte hundert Jahre auf dich gewartet. Diesmal hat selbst ihre Geduld nicht gereicht.",
  Löwe: "Das Brüllen ist verstummt. {n}, dein kleiner König, hat sein Reich verloren, weil niemand mehr an seiner Seite war.",
  Wolf: "{n} hat jede Nacht nach seinem Rudel geheult – nach dir. Niemand hat geantwortet, und so ist der Wolf leise eingeschlafen.",
  Axolotl: "{n} hat immer gelächelt, egal was war. Sogar am Ende hat es noch gelächelt – als hätte es dir längst verziehen.",
  Nilpferd: "{n} hat sich ins kühle Wasser gelegt und gewartet. Die Blasen an der Oberfläche sind leiser geworden, bis sie ganz verschwanden.",
  Otter: "{n} hat seine Lieblingsmuschel festgehalten, bis zuletzt. Sie wäre für dich gewesen.",
  Flamingo: "{n} stand auf einem Bein und hielt tapfer das Gleichgewicht, Tag für Tag. Irgendwann fehlte die Kraft, sich noch aufrecht zu halten.",
  Oktopus: "{n} hätte dich mit allen acht Armen umarmt, wenn du gekommen wärst. Jetzt treibt es still in der Tiefe.",
  Faultier: "{n} hat nie viel verlangt – nur ein bisschen Nähe. Ganz langsam, so wie es alles tat, ist es eingeschlafen.",
  Panda: "{n} hat seinen Bambus nicht mehr angerührt, so sehr hat es dich vermisst. Jetzt ruht es zusammengerollt wie ein kleines schwarz-weisses Kissen.",
  Igel: "{n} hat sich ganz klein zusammengerollt, die Stacheln nach aussen, um nicht zu zeigen, wie traurig es war.",
  Alpaka: "{n}s weiche Wolle hat dich nie mehr gewärmt. Es stand am Zaun und hat gewartet, bis es müde wurde.",
  Papagei: "{n} hat deinen Namen geübt, immer und immer wieder, damit es dich begrüssen kann. Jetzt ist es still im Käfig.",
  Strauss: "{n} hat den Kopf nicht in den Sand gesteckt – es hat jeden Tag nach dir Ausschau gehalten. Bis es nicht mehr konnte.",
  Hund: "{n} lag bis zuletzt an der Tür und hat auf deine Schritte gehört. Ein treuerer Freund hätte nicht auf dich warten können.",
  Fledermaus: "{n} hing jede Nacht kopfüber und hat in die Dunkelheit gelauscht, ob du kommst. Nun ist die Nacht ganz still.",
  Waschbär: "{n} hat jeden Abend kleine Schätze für dich gesammelt und gewaschen. Sie liegen noch da – aber niemand holt sie ab.",
  Schlange: "{n} hat sich ein letztes Mal zusammengerollt und gewartet. Die Klapper am Schwanz ist verstummt.",
  Maus: "{n} hat sich in ihr Nest gekuschelt und von Käse und von dir geträumt. Aus diesem Traum ist sie nicht mehr aufgewacht.",
};

const FALLBACK =
  "{n} hat lange auf dich gewartet. Ohne Pflege wurde es jeden Tag ein bisschen schwächer, bis es schliesslich eingeschlafen ist.";

/** Persoenlicher Abschiedstext fuer ein verhungertes Pet */
export function graveText(species: unknown, name: string): string {
  return (GRAVE_TEXTS[String(species ?? "")] ?? FALLBACK).replaceAll("{n}", name);
}
