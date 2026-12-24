const COMMONS_API_URL = "https://commons.wikimedia.org/w/api.php";
const NETEASE_API_URL = "https://ncm.squid.wtf/api/search";
const MAX_AUDIO_SIZE = 250 * 1024 * 1024;

export function isAuthorizedAudioLicense(licenseName = "") {
  const normalized = licenseName.trim().toLowerCase();
  return normalized === "cc0"
    || normalized === "public domain"
    || /^cc by(?:-sa)?(?: \d+(?:\.\d+)?)?$/.test(normalized);
}

function readMetadataValue(metadata, key) {
  const value = metadata?.[key]?.value;
  if (typeof value !== "string") return "";
  const documentValue = new DOMParser().parseFromString(value, "text/html");
  return documentValue.body.textContent?.trim() ?? "";
}

function getAudioFormat(fileName, mimeType) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (extension === "flac") return { format: "FLAC", quality: "Lossless" };
  if (["wav", "aiff", "aif"].includes(extension)) return { format: extension.toUpperCase(), quality: "Source quality" };
  if (["oga", "ogg", "opus"].includes(extension)) return { format: extension.toUpperCase(), quality: "Source quality" };
  if (extension === "mp3") return { format: "MP3", quality: "Source quality" };
  return { format: mimeType.replace(/^audio\//, "").toUpperCase() || "Audio", quality: "Source quality" };
}

function getPlaybackMimeType(fileName, fallbackMimeType) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (extension === "flac") return "audio/flac";
  if (["wav"].includes(extension)) return "audio/wav";
  if (["aiff", "aif"].includes(extension)) return "audio/aiff";
  if (["oga", "ogg", "opus"].includes(extension)) return "audio/ogg";
  if (extension === "mp3") return "audio/mpeg";
  return fallbackMimeType;
}

export async function searchAuthorizedAudio(searchTerm, signal) {
  const query = searchTerm.trim();
  if (!query) return [];

  const url = new URL(COMMONS_API_URL);
  url.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `${query} filemime:audio`,
    gsrnamespace: "6",
    gsrlimit: "30",
    prop: "imageinfo|info",
    inprop: "url",
    iiprop: "url|mime|size|extmetadata",
    format: "json",
    origin: "*",
  }).toString();

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Wikimedia Commons search failed (${response.status}).`);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.info || "Wikimedia Commons search failed.");
  const pages = Object.values(payload.query?.pages ?? []);
  return pages.map((page) => {
    const image = page.imageinfo?.[0];
    if (!image?.url || !image.mime?.startsWith("audio/")) return null;
    const downloadUrl = new URL(image.url);
    if (downloadUrl.protocol !== "https:" || downloadUrl.hostname !== "upload.wikimedia.org") return null;

    const metadata = image.extmetadata ?? {};
    const licenseName = readMetadataValue(metadata, "LicenseShortName");
    const sourceUrl = page.fullurl;
    if (!isAuthorizedAudioLicense(licenseName) || !sourceUrl?.startsWith("https://commons.wikimedia.org/wiki/File:")) {
      return null;
    }

    const fileName = page.title.replace(/^File:/i, "");
    if (!/\.(flac|wav|aiff|aif|ogg|oga|opus|mp3)$/i.test(fileName)) return null;
    const { format, quality } = getAudioFormat(fileName, image.mime);
    return {
      id: page.pageid,
      title: fileName.replace(/\.[^.]+$/, ""),
      artistName: readMetadataValue(metadata, "Artist")
        || readMetadataValue(metadata, "Credit")
        || "Wikimedia Commons",
      format,
      quality,
      mimeType: getPlaybackMimeType(fileName, image.mime),
      size: Number(image.size) || 0,
      fileName,
      downloadUrl: downloadUrl.toString(),
      sourceUrl,
      licenseName,
      licenseUrl: readMetadataValue(metadata, "LicenseUrl"),
    };
  }).filter(Boolean).sort((first, second) =>
    Number(second.format === "FLAC") - Number(first.format === "FLAC"),
  );
}

export async function searchNetEaseSongs(searchTerm, signal) {
  const query = searchTerm.trim();
  if (!query) return [];

  const url = new URL(NETEASE_API_URL);
  url.search = new URLSearchParams({
    keywords: query,
    type: "1",
    limit: "40",
  }).toString();
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`NetEaseDL search failed (${response.status}).`);
  const payload = await response.json();
  if (payload.code !== undefined && payload.code !== 200) {
    throw new Error(payload.message || `NetEaseDL search failed (${payload.code}).`);
  }

  return (payload.result?.songs ?? []).filter((song) => song?.id && song.name).map((song) => ({
    id: `netease-${song.id}`,
    title: song.name,
    artistName: (song.artists ?? []).map((artist) => artist.name).filter(Boolean).join(", ") || "Unknown artist",
    albumName: song.album?.name || "Unknown album",
    duration: Number(song.duration) || 0,
    sourceUrl: `https://music.163.com/#/song?id=${encodeURIComponent(song.id)}`,
  }));
}

export { MAX_AUDIO_SIZE };
