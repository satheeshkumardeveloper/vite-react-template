import { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import "../styles/Files.css";

type FilesProps = {
	embedded?: boolean;
};

type FileRecord = {
	Key: string;
	LastModified?: Date | string;
	ETag?: string;
	Size?: number;
	StorageClass?: string;
};

type ConfigValues = {
	endpoint: string;
	bucket: string;
	region: string;
	prefix: string;
	accessKey: string;
	secretKey: string;
};

const SAMPLE_MOCK_FILES: FileRecord[] = [
	{
		Key: "documents/project-proposal.pdf",
		LastModified: new Date("2026-08-20"),
		ETag: '"mock-etag-1"',
		Size: 245678,
		StorageClass: "STANDARD",
	},
	{
		Key: "documents/budget-2026.xlsx",
		LastModified: new Date("2026-08-18"),
		ETag: '"mock-etag-2"',
		Size: 156234,
		StorageClass: "STANDARD",
	},
	{
		Key: "images/screenshot-001.png",
		LastModified: new Date("2026-08-25"),
		ETag: '"mock-etag-3"',
		Size: 512048,
		StorageClass: "STANDARD",
	},
	{
		Key: "images/logo.svg",
		LastModified: new Date("2026-08-22"),
		ETag: '"mock-etag-4"',
		Size: 28456,
		StorageClass: "STANDARD",
	},
	{
		Key: "videos/tutorial.mp4",
		LastModified: new Date("2026-08-15"),
		ETag: '"mock-etag-5"',
		Size: 87654321,
		StorageClass: "STANDARD",
	},
	{
		Key: "archive/backup-2026-08.zip",
		LastModified: new Date("2026-08-01"),
		ETag: '"mock-etag-6"',
		Size: 234567890,
		StorageClass: "STANDARD",
	},
];

const SYSTEM_MODE: 0 | 1 =
	typeof window !== "undefined" && /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(window.location.hostname)
		? 0
		: 1;
const FILE_API_BASE = "/api/files";
const THUMB_CONCURRENCY = 6;
const FOLDER_PANEL_DEFAULT_HEIGHT = 220;
const FOLDER_PANEL_MIN_HEIGHT = 120;
const FOLDER_PANEL_MAX_HEIGHT = 900;
const FOLDER_PANEL_STORAGE_KEY = "files.folderPanelHeight";

function clampFolderPanelHeight(value: number) {
	const viewportLimit = window.innerHeight - 120;
	const upper = Math.max(FOLDER_PANEL_MIN_HEIGHT, Math.min(FOLDER_PANEL_MAX_HEIGHT, viewportLimit));
	return Math.round(Math.min(upper, Math.max(FOLDER_PANEL_MIN_HEIGHT, value)));
}

function readStoredFolderPanelHeight() {
	try {
		const stored = Number(window.localStorage.getItem(FOLDER_PANEL_STORAGE_KEY));
		if (Number.isFinite(stored) && stored > 0) return clampFolderPanelHeight(stored);
	} catch {
		// ignore storage errors
	}
	return FOLDER_PANEL_DEFAULT_HEIGHT;
}

function getTimestampForFileName(dateValue = new Date()) {
	const year = dateValue.getFullYear();
	const month = String(dateValue.getMonth() + 1).padStart(2, "0");
	const day = String(dateValue.getDate()).padStart(2, "0");
	const hour = String(dateValue.getHours()).padStart(2, "0");
	const minute = String(dateValue.getMinutes()).padStart(2, "0");
	const second = String(dateValue.getSeconds()).padStart(2, "0");
	const milli = String(dateValue.getMilliseconds()).padStart(3, "0");
	return `${year}${month}${day}_${hour}${minute}${second}_${milli}`;
}

function sanitizeFileName(name: string) {
	return String(name || "")
		.replace(/[\\/:*?"<>|]+/g, "_")
		.replace(/\s+/g, " ")
		.trim();
}

function withPrefix(prefix: string, fileName: string) {
	if (!prefix) return fileName;
	return `${prefix.replace(/^\/+|\/+$/g, "")}/${fileName}`;
}

function getUploadBasePrefix(cfgPrefix: string, targetFolderName: string) {
	const a = (cfgPrefix || "").trim().replace(/^\/+|\/+$/g, "");
	const b = (targetFolderName || "").trim().replace(/^\/+|\/+$/g, "");
	if (a && b) return `${a}/${b}`;
	return a || b || "";
}

function getFolderPathFromKey(key: string) {
	const cleanKey = String(key || "").trim();
	if (!cleanKey.includes("/")) return "(root)";
	return cleanKey.substring(0, cleanKey.lastIndexOf("/"));
}

function getFolderDisplayParts(folderPath: string) {
	if (!folderPath || folderPath === "(root)") {
		return { parent: "(root)", subfolder: "-" };
	}
	const parts = folderPath.split("/").filter(Boolean);
	return {
		parent: parts[0] || "(root)",
		subfolder: parts.length > 1 ? parts.slice(1).join("/") : "-",
	};
}

function isImageKey(key: string) {
	return /\.(jpe?g|png|gif|webp|bmp|svg|ico|avif|tiff?)$/i.test(key || "");
}

function isThumbCacheKey(key: string) {
	return String(key || "").startsWith("thumbs/");
}

function formatBytes(bytes = 0) {
	if (bytes === 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	const i = Math.floor(Math.log(bytes) / Math.log(1024));
	return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${units[i]}`;
}

function getFileIcon(key: string) {
	const ext = (key || "").split(".").pop()?.toLowerCase();
	if (["pdf"].includes(ext ?? "")) return "📄";
	if (["zip", "rar", "gz", "tar", "7z"].includes(ext ?? "")) return "🗜";
	if (["mp4", "mov", "avi", "mkv", "webm"].includes(ext ?? "")) return "🎬";
	if (["mp3", "wav", "ogg", "flac", "aac"].includes(ext ?? "")) return "🎵";
	if (["doc", "docx"].includes(ext ?? "")) return "📝";
	if (["xls", "xlsx", "csv"].includes(ext ?? "")) return "📊";
	if (["ppt", "pptx"].includes(ext ?? "")) return "📑";
	return "📁";
}

function getExtensionFromMime(type: string) {
	if (type === "image/png") return "png";
	if (type === "image/jpeg") return "jpg";
	if (type === "image/webp") return "webp";
	if (type === "image/gif") return "gif";
	if (type === "image/bmp") return "bmp";
	return "png";
}

function getExtensionFromContentType(contentType: string) {
	const type = String(contentType || "").toLowerCase();
	if (!type.includes("/")) return "bin";
	const subtype = type.split("/")[1] || "bin";
	const cleaned = subtype.split(";")[0].trim();
	if (!cleaned) return "bin";
	if (cleaned === "jpeg") return "jpg";
	if (cleaned.includes("svg")) return "svg";
	return cleaned.replace(/[^a-z0-9.+-]/g, "") || "bin";
}

function getFileNameFromUrl(url: string, fallbackExtension = "bin") {
	try {
		const parsed = new URL(url);
		const rawName = (parsed.pathname.split("/").pop() || "").trim();
		const decodedName = sanitizeFileName(decodeURIComponent(rawName));
		if (decodedName) return decodedName;
	} catch {
		// ignore
	}
	return `urlfile_${getTimestampForFileName()}.${fallbackExtension}`;
}

function getThumbKey(originalKey: string): string {
	return `thumbs/${originalKey}`;
}

async function makeThumbDataUrl(url: string, size = 80, quality = 0.55): Promise<string> {
	return new Promise((resolve) => {
		try {
			const img = new Image();
			img.crossOrigin = "anonymous";
			img.onload = () => {
				try {
					const canvas = document.createElement("canvas");
					canvas.width = size;
					canvas.height = size;
					const ctx = canvas.getContext("2d");
					if (ctx) {
						const scale = Math.max(size / img.width, size / img.height);
						const x = (size / 2) - (img.width / 2) * scale;
						const y = (size / 2) - (img.height / 2) * scale;
						ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
					}
					resolve(canvas.toDataURL("image/jpeg", quality));
				} catch {
					resolve("");
				}
			};
			img.onerror = () => resolve("");
			img.src = url;
		} catch {
			resolve("");
		}
	});
}

async function uploadThumbToR2(
	settings: ConfigValues,
	thumbKey: string,
	dataUrl: string,
): Promise<boolean> {
	if (!dataUrl.startsWith("data:")) return false;
	try {
		const blobResponse = await fetch(dataUrl);
		const blob = await blobResponse.blob();
		const file = new File([blob], thumbKey, { type: "image/jpeg" });

		const formData = new FormData();
		formData.append("prefix", "");
		formData.append("files", file, thumbKey);
		if (settings.endpoint) formData.append("endpoint", settings.endpoint);
		if (settings.bucket) formData.append("bucket", settings.bucket);
		if (settings.region) formData.append("region", settings.region);
		if (settings.accessKey) formData.append("accessKey", settings.accessKey);
		if (settings.secretKey) formData.append("secretKey", settings.secretKey);

		const response = await fetch(`${FILE_API_BASE}/upload`, {
			method: "POST",
			body: formData,
		});
		return response.ok;
	} catch {
		return false;
	}
}

async function loadThumbWithCache(
	settings: ConfigValues,
	originalKey: string,
	signedOriginalUrl: string,
): Promise<string> {
	const thumbKey = getThumbKey(originalKey);

	// Try to load thumb from R2 - construct the proper download URL for thumbs folder
	try {
		const thumbDownloadUrl = `${FILE_API_BASE}/download?key=${encodeURIComponent(thumbKey)}`;
		const response = await fetch(thumbDownloadUrl);
		if (response.ok) {
			return thumbDownloadUrl;
		}
	} catch {
		// Thumb not found, will create
	}

	// Thumb doesn't exist, create and upload
	if (!signedOriginalUrl.startsWith("data:")) {
		const thumbDataUrl = await makeThumbDataUrl(signedOriginalUrl, 80, 0.55);
		if (thumbDataUrl) {
			const uploadSuccess = await uploadThumbToR2(settings, thumbKey, thumbDataUrl);
			if (uploadSuccess) {
				const thumbDownloadUrl = `${FILE_API_BASE}/download?key=${encodeURIComponent(thumbKey)}`;
				return thumbDownloadUrl;
			}
		}
	}

	// Fallback to original
	return signedOriginalUrl;
}

export function Files({ embedded }: FilesProps) {
	const [settings, setSettings] = useState<ConfigValues>({
		endpoint: "https://154ae3f25894982cac7efae1a24569ae.r2.cloudflarestorage.com",
		bucket: "sathesh",
		region: "auto",
		prefix: "",
		accessKey: "422be9dec1585909153c34f9524f715d",
		secretKey: "4bcafc797df3f74247aab1469e53c8cd0b7e7960174e7c641d19752366832cdf",
	});
	const [files, setFiles] = useState<FileRecord[]>([]);
	const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
	const [searchTerm, setSearchTerm] = useState("");
	const [status, setStatus] = useState("");
	const [statusKind, setStatusKind] = useState<"ok" | "error" | "">("");
	const [uploadFolderName, setUploadFolderName] = useState("");
	const [pastedImages, setPastedImages] = useState<File[]>([]);
	const [urlFiles, setUrlFiles] = useState<File[]>([]);
	const [showThumbs, setShowThumbs] = useState(false);
	const [galleryViewEnabled, setGalleryViewEnabled] = useState(false);
	const [folderFilter, setFolderFilter] = useState("");
	const [uploadFolderOptions, setUploadFolderOptions] = useState<string[]>([]);
	const [allFolders, setAllFolders] = useState<string[]>([]);
	const [uploadFolderMenuOpen, setUploadFolderMenuOpen] = useState(false);
	const [uploadFolderActiveIndex, setUploadFolderActiveIndex] = useState(0);
	const [showConfirm, setShowConfirm] = useState(false);
	const [confirmText, setConfirmText] = useState("");
	const [confirmAction, setConfirmAction] = useState<(() => Promise<void> | void) | null>(null);
	const [showDeleteLoader, setShowDeleteLoader] = useState(false);
	const [deleteLoaderText, setDeleteLoaderText] = useState("Deleting...");
	const [thumbModalSrc, setThumbModalSrc] = useState<string | null>(null);
	const [uploadProgress, setUploadProgress] = useState({ visible: false, percent: 0, label: "Preparing upload..." });
	const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
	const [loadingFiles, setLoadingFiles] = useState(false);
	const [folderPanelHeight, setFolderPanelHeight] = useState<number>(() => readStoredFolderPanelHeight());
	const [folderResizing, setFolderResizing] = useState(false);
	const folderResizeRef = useRef<{ startY: number; startHeight: number } | null>(null);

	useEffect(() => {
		try {
			window.localStorage.setItem(FOLDER_PANEL_STORAGE_KEY, String(folderPanelHeight));
		} catch {
			// ignore storage errors
		}
	}, [folderPanelHeight]);

	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const folderInputRef = useRef<HTMLInputElement | null>(null);
	const uploadFolderMenuRef = useRef<HTMLDivElement | null>(null);
	const uploadFolderSelectRef = useRef<HTMLDivElement | null>(null);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const statusRef = useRef<string>("");
	const thumbRequestedRef = useRef<Set<string>>(new Set());

	const setStatusMessage = (message: string, kind: "ok" | "error" | "" = "") => {
		setStatus(message);
		setStatusKind(kind);
		statusRef.current = message;
	};

	const folderInputProps = {
		webkitdirectory: "",
		directory: "",
	} as Record<string, string>;

	const getUploadQueue = () => {
		const fileList = fileInputRef.current?.files ? Array.from(fileInputRef.current.files) : [];
		const folderList = folderInputRef.current?.files ? Array.from(folderInputRef.current.files) : [];
		return [...fileList, ...folderList, ...pastedImages, ...urlFiles];
	};

	const createFolderTree = (paths: string[]) => {
		const root: Record<string, any> = {};
		for (const path of paths) {
			if (!path || path === "(root)") continue;
			const segments = path.split("/").filter(Boolean);
			let pointer = root;
			for (const segment of segments) {
				if (!pointer[segment]) pointer[segment] = {};
				pointer = pointer[segment];
			}
		}
		return root;
	};

	const folderSearchQuery = searchTerm.trim().toLowerCase();

	const filteredFolderPaths = useMemo(() => {
		if (!folderSearchQuery) return allFolders;
		return allFolders.filter((folderPath) => {
			const normalized = folderPath.toLowerCase();
			return (
				normalized.includes(folderSearchQuery) ||
				folderPath.split("/").some((part) => part.toLowerCase().includes(folderSearchQuery))
			);
		});
	}, [allFolders, folderSearchQuery]);

	const folderTreeData = useMemo(() => {
		const tree = createFolderTree(filteredFolderPaths);
		return { tree, folderSet: new Set(filteredFolderPaths) };
	}, [filteredFolderPaths]);

	const filteredFiles = useMemo(() => {
		return files.filter((item) => {
			const folder = getFolderPathFromKey(item.Key || "");
			const folderMatched =
				folderFilter === ""
					? true
					: folderFilter === "(root)"
						? folder === "(root)"
						: folder === folderFilter || folder.startsWith(`${folderFilter}/`);
			return folderMatched;
		});
	}, [files, folderFilter]);

	const loadFilesByFolder = async (folderPath: string) => {
		setLoadingFiles(true);
		try {
			if (SYSTEM_MODE === 0) {
				// Mock mode: filter sample files by folder
				const filtered = SAMPLE_MOCK_FILES.filter((item) => {
					const itemFolder = getFolderPathFromKey(item.Key || "");
					if (folderPath === "(root)") return itemFolder === "(root)";
					return itemFolder === folderPath || itemFolder.startsWith(`${folderPath}/`);
				});
				const visibleFiles = filtered.filter((item) => !isThumbCacheKey(item.Key));
				setFiles(visibleFiles);
			} else {
				const response = await fetch(`${FILE_API_BASE}/by-folder?folder=${encodeURIComponent(folderPath)}`, {
					cache: "no-store",
				});
				if (!response.ok) {
					throw new Error(await response.text());
				}
				const payload = (await response.json()) as FileRecord[];
				const visibleFiles = payload.filter((item) => !isThumbCacheKey(item.Key));
				setFiles(visibleFiles);
			}
			setSelectedKeys([]);
			setStatusMessage(`Loaded files from ${folderPath}.`, "ok");
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setFiles([]);
			setStatusMessage(`Failed to load files: ${message}`, "error");
		} finally {
			setLoadingFiles(false);
		}
	};

	const browseFolder = (path: string) => {
		setFolderFilter(path);
		setGalleryViewEnabled(false);
		loadFilesByFolder(path);
	};

	const handleSelectRow = (key: string, checked: boolean) => {
		setSelectedKeys((prev) => {
			if (checked) return [...new Set([...prev, key])];
			return prev.filter((item) => item !== key);
		});
	};

	const getDownloadUrl = async (key: string, forceDownload = false) => {
		if (SYSTEM_MODE === 0) {
			return `data:text/plain,Mock%20Download:%20${encodeURIComponent(key)}`;
		}
		const params = new URLSearchParams({ key });
		if (forceDownload) params.set("download", "1");
		return `${FILE_API_BASE}/download?${params.toString()}`;
	};

	const getObjectKeyFromFile = (file: File, prefix: string) => {
		const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath && (file as File & { webkitRelativePath?: string }).webkitRelativePath.trim()
			? (file as File & { webkitRelativePath?: string }).webkitRelativePath
			: file.name;
		const normalizedPath = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
		return withPrefix(prefix, normalizedPath);
	};

	const addFileFromUrl = async () => {
		const rawUrl = (document.getElementById("sourceUrl") as HTMLInputElement | null)?.value?.trim() || "";
		if (!rawUrl) {
			setStatusMessage("Enter a file URL first.", "error");
			return;
		}
		let parsedUrl: URL;
		try {
			parsedUrl = new URL(rawUrl);
			if (!/^https?:$/i.test(parsedUrl.protocol)) {
				throw new Error("Only http/https URLs are allowed.");
			}
		} catch {
			setStatusMessage("Invalid URL. Use a valid http/https file URL.", "error");
			return;
		}

		try {
			setStatusMessage("Fetching file from URL...");
			const response = await fetch(parsedUrl.href, { mode: "cors" });
			if (!response.ok) throw new Error(`Fetch failed: HTTP ${response.status}`);
			const blob = await response.blob();
			const extension = getExtensionFromContentType(blob.type);
			let fileName = getFileNameFromUrl(parsedUrl.href, extension);
			if (!fileName.includes(".")) fileName = `${fileName}.${extension}`;
			const nextFile = new File([blob], fileName, { type: blob.type || "application/octet-stream", lastModified: Date.now() });
			setUrlFiles((prev) => [...prev, nextFile]);
			const sourceUrlInput = document.getElementById("sourceUrl") as HTMLInputElement | null;
			if (sourceUrlInput) sourceUrlInput.value = "";
			setStatusMessage(`Added URL file: ${nextFile.name}`);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (String(message).toLowerCase().includes("cors")) {
				setStatusMessage("URL fetch failed due to CORS on source URL. Allow CORS there or use backend proxy.", "error");
				return;
			}
			setStatusMessage(`URL add failed: ${message}`, "error");
		}
	};

	const normalizePastedFile = (file: File, indexOffset = 0) => {
		const ext = getExtensionFromMime(file.type || "image/png");
		const timestamp = getTimestampForFileName(new Date());
		const suffix = indexOffset > 0 ? `_${indexOffset + 1}` : "";
		const baseName = `image_${timestamp}${suffix}.${ext}`;
		return new File([file], baseName, { type: file.type || "image/png", lastModified: Date.now() });
	};

	const addPastedImagesFromClipboard = (event: React.ClipboardEvent<HTMLDivElement>) => {
		event.preventDefault();
		const clipboardData = event.clipboardData;
		if (!clipboardData) return;
		const added: File[] = [];
		for (const item of Array.from(clipboardData.items)) {
			if (item.type.startsWith("image/")) {
				const file = item.getAsFile();
				if (file) added.push(file);
			}
		}
		if (!added.length && clipboardData.files && clipboardData.files.length) {
			for (const file of Array.from(clipboardData.files)) {
				if (file.type.startsWith("image/")) added.push(file);
			}
		}
		if (!added.length) return;
		const startIndex = pastedImages.length;
		const normalized = added.map((file, index) => normalizePastedFile(file, startIndex + index));
		setPastedImages((prev) => [...prev, ...normalized]);
		setStatusMessage(`Added ${added.length} pasted image${added.length === 1 ? "" : "s"}.`);
	};

	const clearPastedAndUrlFiles = () => {
		setPastedImages([]);
		setUrlFiles([]);
		setStatusMessage("Cleared pasted and URL files.");
	};

	const loadFolders = async () => {
		try {
			setStatusMessage("Loading folder structure...");
			let folderList: string[] = [];
			if (SYSTEM_MODE === 0) {
				// Mock mode: extract folders from sample files
				const folderSet = new Set<string>();
				for (const item of SAMPLE_MOCK_FILES) {
					const folderPath = getFolderPathFromKey(item.Key || "");
					if (folderPath && folderPath !== "(root)" && !folderPath.startsWith("thumbs")) folderSet.add(folderPath);
				}
				folderList = Array.from(folderSet).sort((a, b) => a.localeCompare(b));
			} else {
				const response = await fetch(`${FILE_API_BASE}/folders`, { cache: "no-store" });
				if (!response.ok) {
					throw new Error(await response.text());
				}
				const payload = (await response.json()) as { folders: string[] };
				folderList = payload.folders || [];
			}
			// Store all folders for tree display
			setAllFolders(folderList);
			setUploadFolderOptions(folderList);
			setFiles([]);
			setSelectedKeys([]);
			setStatusMessage("Folders loaded. Select a folder to view files.", "ok");
			// Do not load root files automatically; user must click a folder to load files.
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`Failed to load folders: ${message}`, "error");
		}
	};

	useEffect(() => {
		loadFolders();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const confirmActionWithText = async (message: string, action: () => Promise<void> | void) => {
		setConfirmText(message);
		setConfirmAction(() => action);
		setShowConfirm(true);
	};

	const handleDeleteSelected = async () => {
		if (!selectedKeys.length) {
			setStatusMessage("Select one or more files to delete.", "error");
			return;
		}
		await confirmActionWithText(`Delete ${selectedKeys.length} selected file${selectedKeys.length === 1 ? "" : "s"}?`, async () => {
			setShowDeleteLoader(true);
			setDeleteLoaderText(`Deleting ${selectedKeys.length} file${selectedKeys.length === 1 ? "" : "s"}...`);
			try {
				if (SYSTEM_MODE === 0) {
					setFiles((prev) => prev.filter((item) => !selectedKeys.includes(item.Key)));
				} else {
					const response = await fetch(FILE_API_BASE, {
						method: "DELETE",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ keys: selectedKeys }),
					});
					if (!response.ok) {
						throw new Error(await response.text());
					}
				}
				setSelectedKeys([]);
				setStatusMessage(`Deleted ${selectedKeys.length} selected file${selectedKeys.length === 1 ? "" : "s"}.`, "ok");
				await loadFilesByFolder(folderFilter);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				setStatusMessage(`Delete failed: ${message}`, "error");
			} finally {
				setShowDeleteLoader(false);
				setShowConfirm(false);
			}
		});
	};

	const handleDownloadSelected = async () => {
		if (!selectedKeys.length) {
			setStatusMessage("Select one or more files to download.", "error");
			return;
		}
		try {
			const zip = new JSZip();
			for (const key of selectedKeys) {
				const url = await getDownloadUrl(key, false);
				const response = await fetch(url, { cache: "no-store" });
				if (!response.ok) throw new Error(`Download failed for ${key}: HTTP ${response.status}`);
				const blob = await response.blob();
				zip.file(key, blob);
			}
			const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
			const url = URL.createObjectURL(zipBlob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `selected_${getTimestampForFileName()}.zip`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			setStatusMessage("Download started.", "ok");
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`Download selected failed: ${message}`, "error");
		}
	};

	const uploadFiles = async () => {
		const selectedItems = getUploadQueue();
		if (!selectedItems.length) {
			setStatusMessage("Please choose files, folder, and/or paste images to upload.", "error");
			return;
		}
		try {
			setUploadProgress({ visible: true, percent: 0, label: "Preparing upload..." });
			const targetFolderName = uploadFolderName.trim();
			const uploadBasePrefix = getUploadBasePrefix(settings.prefix, targetFolderName);
			if (SYSTEM_MODE === 0) {
				for (let i = 0; i < selectedItems.length; i++) {
					const file = selectedItems[i];
					const key = getObjectKeyFromFile(file, uploadBasePrefix);
					setFiles((prev) => [...prev, { Key: key, LastModified: new Date(), ETag: `"mock-etag-${Date.now()}-${i}"`, Size: file.size, StorageClass: "STANDARD" }]);
					const progress = ((i + 1) / selectedItems.length) * 100;
					setUploadProgress({ visible: true, percent: progress, label: `Uploading ${i + 1}/${selectedItems.length}...` });
				}
				setStatusMessage(`Upload complete (${selectedItems.length} file${selectedItems.length === 1 ? "" : "s"}).`, "ok");
				if (fileInputRef.current) fileInputRef.current.value = "";
				if (folderInputRef.current) folderInputRef.current.value = "";
				setPastedImages([]);
				setUrlFiles([]);
				setUploadFolderName("");
				setUploadProgress({ visible: false, percent: 100, label: "Upload complete" });
				await loadFolders();
			} else {
				const formData = new FormData();
				formData.append("prefix", uploadBasePrefix);
				
				// Include S3 credentials
				if (settings.endpoint) formData.append("endpoint", settings.endpoint);
				if (settings.bucket) formData.append("bucket", settings.bucket);
				if (settings.region) formData.append("region", settings.region);
				if (settings.accessKey) formData.append("accessKey", settings.accessKey);
				if (settings.secretKey) formData.append("secretKey", settings.secretKey);
				
				for (let i = 0; i < selectedItems.length; i++) {
					const file = selectedItems[i];
					formData.append("files", file, file.name);
					const progress = ((i + 1) / selectedItems.length) * 50;
					setUploadProgress({ visible: true, percent: progress, label: `Preparing ${i + 1}/${selectedItems.length}...` });
				}
				
				setUploadProgress({ visible: true, percent: 50, label: "Sending to server..." });
				const response = await fetch(`${FILE_API_BASE}/upload`, {
					method: "POST",
					body: formData,
				});
				if (!response.ok) {
					throw new Error(await response.text());
				}
				setUploadProgress({ visible: true, percent: 100, label: "Upload complete" });
				setStatusMessage(`Upload complete (${selectedItems.length} file${selectedItems.length === 1 ? "" : "s"}).`, "ok");
				if (fileInputRef.current) fileInputRef.current.value = "";
				if (folderInputRef.current) folderInputRef.current.value = "";
				setPastedImages([]);
				setUrlFiles([]);
				setUploadFolderName("");
				setTimeout(() => setUploadProgress({ visible: false, percent: 0, label: "Preparing upload..." }), 800);
				await loadFolders();
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`Upload failed: ${message}`, "error");
			setUploadProgress({ visible: false, percent: 0, label: "Preparing upload..." });
		}
	};

	const getFolderNameTree = (list: FileRecord[]) => {
		const folderSet = new Set<string>();
		for (const item of list) {
			const folderPath = getFolderPathFromKey(item.Key || "");
			if (folderPath && folderPath !== "(root)") folderSet.add(folderPath);
		}
		return Array.from(folderSet).sort((a, b) => a.localeCompare(b));
	};

	useEffect(() => {
		setUploadFolderOptions(getFolderNameTree(files));
	}, [files]);

	const getFlatFolderList = (tree: Record<string, any>, parentPath = ""): string[] => {
		const entries = Object.keys(tree).sort((a, b) => a.localeCompare(b));
		const result: string[] = [];
		entries.forEach((name) => {
			const fullPath = parentPath ? `${parentPath}/${name}` : name;
			result.push(fullPath);
			result.push(...getFlatFolderList(tree[name], fullPath));
		});
		return result;
	};

	const renderTreeNodes = (tree: Record<string, any>) => {
		const flatFolders = getFlatFolderList(tree);
		if (!flatFolders.length) return null;
		return (
			<div className="folder-grid">
				{flatFolders.map((folderPath) => {
					const folderName = folderPath.split("/").pop() || folderPath;
					return (
						<button
							key={folderPath}
							type="button"
							className={`folder-grid-item ${folderFilter === folderPath ? "active" : ""}`}
							onClick={() => browseFolder(folderPath)}
							title={folderPath}
						>
							<span className="folder-grid-icon">📁</span>
							<span className="folder-grid-name">{folderName}</span>
						</button>
					);
				})}
			</div>
		);
	};

	const handleDownloadOne = async (key: string) => {
		try {
			const url = await getDownloadUrl(key, true);
			window.open(url, "_blank", "noopener,noreferrer");
			setStatusMessage("Signed download link opened.", "ok");
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`Download failed: ${message}`, "error");
		}
	};

	const handleViewOne = async (key: string) => {
		try {
			const url = await getDownloadUrl(key, false);
			window.open(url, "_blank", "noopener,noreferrer");
			setStatusMessage("Signed view link opened.", "ok");
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`View failed: ${message}`, "error");
		}
	};

	const deleteSingleKey = async (key: string) => {
		await confirmActionWithText(`Delete ${key}?`, async () => {
			setShowDeleteLoader(true);
			setDeleteLoaderText(`Deleting ${key}...`);
			try {
				if (SYSTEM_MODE === 0) {
					setFiles((prev) => prev.filter((item) => item.Key !== key));
				} else {
					const response = await fetch(FILE_API_BASE, {
						method: "DELETE",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ keys: [key] }),
					});
					if (!response.ok) {
						throw new Error(await response.text());
					}
				}
				setStatusMessage("File deleted.", "ok");
				await loadFilesByFolder(folderFilter);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				setStatusMessage(`Delete failed: ${message}`, "error");
			} finally {
				setShowDeleteLoader(false);
				setShowConfirm(false);
			}
		});
	};

	const handleUploadFolderMenu = (value: string) => {
		const filtered = !value
			? uploadFolderOptions
			: uploadFolderOptions.filter((folderPath) => folderPath.toLowerCase().includes(value.toLowerCase()));
		return filtered;
	};

	useEffect(() => {
		const handleDocumentClick = (event: MouseEvent) => {
			if (uploadFolderSelectRef.current && !uploadFolderSelectRef.current.contains(event.target as Node)) {
				setUploadFolderMenuOpen(false);
			}
		};
		document.addEventListener("click", handleDocumentClick);
		return () => document.removeEventListener("click", handleDocumentClick);
	}, []);

	const selectAllVisible = () => {
		if (selectedKeys.length === filteredFiles.length) {
			setSelectedKeys([]);
		} else {
			setSelectedKeys(filteredFiles.map((item) => item.Key));
		}
	};

	const totalSelected = selectedKeys.length;
	const folderSuggestions = handleUploadFolderMenu(uploadFolderName);
	
	useEffect(() => {
		if (!folderSuggestions.length) {
			setUploadFolderActiveIndex(0);
			return;
		}
		setUploadFolderActiveIndex((prev) => Math.min(prev, folderSuggestions.length - 1));
	}, [folderSuggestions.length]);

	// Load thumbnails when enabled: parallel pool, each thumb shown as soon as it is ready
	useEffect(() => {
		if (!showThumbs || filteredFiles.length === 0) {
			return;
		}

		const pending = filteredFiles.filter((file) => {
			if (!isImageKey(file.Key)) return false;
			if (thumbRequestedRef.current.has(file.Key)) return false;
			thumbRequestedRef.current.add(file.Key);
			return true;
		});
		if (!pending.length) return;

		const publishThumb = (key: string, url: string) => {
			setThumbUrls((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }));
		};

		const loadOne = async (file: FileRecord) => {
			try {
				if (SYSTEM_MODE === 0) {
					publishThumb(file.Key, "/static-workers/images.jpg");
					return;
				}
				const signedUrl = await getDownloadUrl(file.Key, false);
				const thumbUrl = await loadThumbWithCache(settings, file.Key, signedUrl);
				publishThumb(file.Key, thumbUrl);
			} catch {
				// Allow a retry on the next run
				thumbRequestedRef.current.delete(file.Key);
			}
		};

		let cursor = 0;
		const runWorker = async () => {
			while (cursor < pending.length) {
				const file = pending[cursor];
				cursor += 1;
				await loadOne(file);
			}
		};

		const workerCount = Math.min(THUMB_CONCURRENCY, pending.length);
		for (let i = 0; i < workerCount; i++) {
			void runWorker();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [showThumbs, filteredFiles]);

	const handleFolderResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		folderResizeRef.current = { startY: event.clientY, startHeight: folderPanelHeight };
		setFolderResizing(true);
	};

	const handleFolderResizeMove = (event: React.PointerEvent<HTMLDivElement>) => {
		const drag = folderResizeRef.current;
		if (!drag) return;
		setFolderPanelHeight(clampFolderPanelHeight(drag.startHeight + event.clientY - drag.startY));
	};

	const handleFolderResizeEnd = (event: React.PointerEvent<HTMLDivElement>) => {
		folderResizeRef.current = null;
		setFolderResizing(false);
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	};

	const handleFolderResizeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
		const step = event.shiftKey ? 60 : 20;
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setFolderPanelHeight((prev) => clampFolderPanelHeight(prev + step));
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			setFolderPanelHeight((prev) => clampFolderPanelHeight(prev - step));
		} else if (event.key === "Home") {
			event.preventDefault();
			setFolderPanelHeight(FOLDER_PANEL_DEFAULT_HEIGHT);
		}
	};

	return (
		<div className={`files-wrapper ${embedded ? "embedded" : ""}`}>
			<div className="files-shell" data-embedded={embedded ? "true" : "false"}>
				
				<div className="card">
					<div className="card-head">
						<h2>Upload Files</h2>
						<button type="button" className="toggle-btn secondary" aria-expanded={false} onClick={() => document.getElementById("uploadBody")?.classList.toggle("hidden")}>v</button>
					</div>
					<div id="uploadBody" className="hidden">
						<div className="upload-layout">
						<div className="upload-grid">
							<div className="field-card">
								<label htmlFor="files">Select files (multi upload)</label>
								<input id="files" ref={fileInputRef} type="file" multiple />
								<label htmlFor="folderInput" style={{ marginTop: 10 }}>Select folder (upload with folder name)</label>
								<input id="folderInput" ref={folderInputRef} type="file" {...folderInputProps} multiple />
								<label htmlFor="uploadFolderName" style={{ marginTop: 10 }}>Upload Folder Name (target)</label>
								<div ref={uploadFolderSelectRef} className="folder-select">
									<input
										id="uploadFolderName"
										className="folder-select-input"
										type="text"
										placeholder="example: invoices/2026"
										autoComplete="off"
										value={uploadFolderName}
										onChange={(event) => setUploadFolderName(event.target.value)}
										onFocus={() => setUploadFolderMenuOpen(true)}
									/>
									<button
										type="button"
										className="folder-select-toggle secondary"
										title="Show folder suggestions"
										onClick={() => setUploadFolderMenuOpen((prev) => !prev)}
									>
										▼
									</button>
									<div ref={uploadFolderMenuRef} className={`folder-select-menu ${uploadFolderMenuOpen ? "" : "hidden"}`} role="listbox" aria-label="Folder suggestions">
										{folderSuggestions.length ? (
											folderSuggestions.map((folderPath, index) => (
												<button
													type="button"
													key={folderPath}
													className={`folder-option ${index === uploadFolderActiveIndex ? "active" : ""}`}
													onClick={() => {
														setUploadFolderName(folderPath);
														setUploadFolderMenuOpen(false);
													}}
												>
													{folderPath}
												</button>
											))
										) : (
											<div className="folder-option-empty">{uploadFolderOptions.length ? "No matching folders" : "No folders available yet"}</div>
										)}
									</div>
								</div>
								<div className="hint">All selected files will be uploaded inside this folder path.</div>
							</div>
							<div className="field-card">
								<label htmlFor="sourceUrl" style={{ marginTop: 10 }}>Upload from URL</label>
								<div className="url-upload-row">
									<input id="sourceUrl" type="url" placeholder="https://example.com/file.jpg" autoComplete="off" />
									<button type="button" className="secondary" onClick={addFileFromUrl}>Add URL File</button>
								</div>
								<div className="hint">URL must allow CORS to be fetched by browser.</div>
								<div className="paste-zone" tabIndex={0} onPaste={addPastedImagesFromClipboard} onClick={(event) => (event.currentTarget as HTMLDivElement).focus()}>
									Paste image here (Ctrl+V)
								</div>
								<div className="paste-meta">
									<span>Pasted images: {pastedImages.length} | URL files: {urlFiles.length}</span>
									<button type="button" className="secondary small-btn" onClick={clearPastedAndUrlFiles}>Clear</button>
								</div>
							</div>
						</div>
						<div className="upload-submit-row">
							<button type="button" onClick={uploadFiles}>Upload</button>
						</div>
					</div>
			</div>
			{uploadProgress.visible && (
				<div className="progress-wrap">
					<div className="progress-top">
						<span>{uploadProgress.label}</span>
						<span>{uploadProgress.percent.toFixed(1)}%</span>
					</div>
					<div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(uploadProgress.percent)}>
						<div className="progress-fill" style={{ width: `${uploadProgress.percent}%` }} />
					</div>
				</div>
			)}
		</div>

		<div className="card">
			<div className="list-top-row">
				<div className="list-top-left">
					<span className="pill">{files.length} file{files.length === 1 ? "" : "s"}</span>
				</div>
						<div className="list-top-center">
							<button type="button" className="secondary" onClick={() => loadFilesByFolder(folderFilter)}>Refresh List</button>
						</div>
						<div className="list-top-right select-tools">
							<button type="button" className={`icon-btn secondary ${showThumbs ? "active" : ""}`} onClick={() => setShowThumbs((prev) => !prev)} title={showThumbs ? "Thumbnails ON — click to disable" : "Thumbnails OFF — click to enable"} aria-label="Toggle thumbnails" aria-pressed={showThumbs}>
								🖼
							</button>
							<button type="button" className={`icon-btn secondary ${galleryViewEnabled ? "active" : ""}`} onClick={() => setGalleryViewEnabled((prev) => !prev)} title={galleryViewEnabled ? "Gallery View ON — click to disable" : "Gallery View OFF — click to enable"} aria-label="Toggle gallery view" aria-pressed={galleryViewEnabled}>
								▦
							</button>
							<button type="button" className="icon-btn secondary" onClick={handleDownloadSelected} title="Download selected files" aria-label="Download selected files" disabled={!totalSelected}>
								⬇
							</button>
							<button type="button" className="icon-btn danger" onClick={handleDeleteSelected} title="Delete selected files" aria-label="Delete selected files" disabled={!totalSelected}>
								🗑
							</button>
						</div>
					</div>
					<div className="search-box">
						<input id="searchKey" ref={searchInputRef} type="text" placeholder="Search folders..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
					</div>
					<div className="folder-toolbar">
						<div className="folder-tree-head">
							<span className="folder-tree-title">Folders</span>
							<button type="button" className={`folder-chip ${folderFilter === "(root)" ? "active" : ""}`} onClick={() => {
								setFolderFilter("(root)");
								setFiles([]);
								setSelectedKeys([]);
								setStatusMessage("Root folder selected. Click a folder to load its files.", "ok");
							}}>Root</button>
							<button type="button" className={`folder-chip ${folderFilter === "" ? "active" : ""}`} onClick={() => {
								setFolderFilter("");
								setFiles([]);
								setSelectedKeys([]);
								setStatusMessage("All folders selected. Click a folder to load its files.", "ok");
							}}>All folders</button>
						</div>
						<div className="folder-tree-wrap" style={{ height: folderPanelHeight }}>{renderTreeNodes(folderTreeData.tree)}</div>
						<div
							className={`folder-resize-handle ${folderResizing ? "dragging" : ""}`}
							role="separator"
							tabIndex={0}
							aria-orientation="horizontal"
							aria-label="Resize folder list"
							aria-valuemin={FOLDER_PANEL_MIN_HEIGHT}
							aria-valuemax={FOLDER_PANEL_MAX_HEIGHT}
							aria-valuenow={folderPanelHeight}
							title="Drag to resize. Double-click or press Home to reset."
							onPointerDown={handleFolderResizeStart}
							onPointerMove={handleFolderResizeMove}
							onPointerUp={handleFolderResizeEnd}
							onPointerCancel={handleFolderResizeEnd}
							onDoubleClick={() => setFolderPanelHeight(FOLDER_PANEL_DEFAULT_HEIGHT)}
							onKeyDown={handleFolderResizeKey}
						>
							<span className="folder-resize-grip" aria-hidden="true" />
						</div>
					</div>
					<div className="table-wrap" hidden={galleryViewEnabled} aria-busy={loadingFiles}>
						{loadingFiles ? (
							<div className="files-loading-state">
								<div className="loader-box">
									<div className="spinner" aria-hidden="true" />
									<span>Loading files...</span>
								</div>
							</div>
						) : null}
						<table>
							<thead>
								<tr>
									<th className="sel-col"><input id="selectAllRows" type="checkbox" title="Select all" aria-label="Select all" checked={filteredFiles.length > 0 && selectedKeys.length === filteredFiles.length} onChange={() => selectAllVisible()} /></th>
									<th style={{ width: "16%" }}>Parent</th>
									<th style={{ width: "20%" }}>Sub-folder</th>
									<th style={{ width: "31%" }}>Key</th>
									<th style={{ width: "15%" }}>Size</th>
									<th style={{ width: 240 }}>Actions</th>
								</tr>
							</thead>
							<tbody>
								{filteredFiles.length ? (
									filteredFiles.map((item) => {
										const folderPath = getFolderPathFromKey(item.Key || "");
										const folderParts = getFolderDisplayParts(folderPath);
										const selected = selectedKeys.includes(item.Key);
										return (
											<tr key={item.Key} data-key={item.Key} data-folder={folderPath}>
												<td className="sel-col"><input type="checkbox" className="row-check" checked={selected} onChange={(event) => handleSelectRow(item.Key, event.currentTarget.checked)} /></td>
												<td className="parent-cell"><button type="button" className="folder-link" onClick={() => browseFolder(folderPath)}>{folderParts.parent}</button></td>
												<td className="subfolder-cell">{folderParts.subfolder}</td>
												<td className="key-cell">
													{isImageKey(item.Key) ? (
														<>
															{showThumbs && thumbUrls[item.Key] ? (
																<img
																	className="thumb"
																	alt={item.Key}
																	title="Click to preview thumbnail"
																	loading="lazy"
																	decoding="async"
																	src={thumbUrls[item.Key]}
																	onClick={() => setThumbModalSrc(thumbUrls[item.Key])}
																	style={{ cursor: "pointer" }}
																/>
															) : (
																<div className="thumb-placeholder">🖼️</div>
															)}
														</>
													) : (
														<div className="thumb-placeholder">{getFileIcon(item.Key)}</div>
													)}
													<span className="key-text">{item.Key}</span>
												</td>
												<td>{formatBytes(item.Size || 0)}</td>
												<td className=""><div className="action-buttons"><button type="button" className="icon-btn secondary" onClick={() => handleViewOne(item.Key)} title="View">👁</button><button type="button" className="icon-btn secondary" onClick={() => handleDownloadOne(item.Key)} title="Download">⬇</button><button type="button" className="icon-btn danger" onClick={() => deleteSingleKey(item.Key)} title="Delete">🗑</button></div></td>
											</tr>
										);
									})
								) : (
									<tr><td colSpan={6} style={{ color: "var(--files-muted)" }}>No files found.</td></tr>
								)}
							</tbody>
							</table>
						</div>
						<div className={`gallery-wrap ${galleryViewEnabled ? "" : "hidden"}`} aria-busy={loadingFiles}>
							{loadingFiles ? (
								<div className="files-loading-state">
									<div className="loader-box">
										<div className="spinner" aria-hidden="true" />
										<span>Loading files...</span>
									</div>
								</div>
							) : null}
							{filteredFiles.length ? (
								filteredFiles.map((item) => {
									const folderPath = getFolderPathFromKey(item.Key || "");
									const folderParts = getFolderDisplayParts(folderPath);
									return (
										<div className="gallery-card" key={item.Key} data-key={item.Key} data-folder={folderPath}>
											<div className="gallery-head">
												<input type="checkbox" className="row-check" checked={selectedKeys.includes(item.Key)} onChange={(event) => handleSelectRow(item.Key, event.currentTarget.checked)} />
												<span className="gallery-size">{formatBytes(item.Size || 0)}</span>
											</div>
											<div>
												{isImageKey(item.Key) && showThumbs && thumbUrls[item.Key] ? (
													<img
														src={thumbUrls[item.Key]}
														alt={item.Key}
														className="thumb thumb-gallery"
														onClick={() => setThumbModalSrc(thumbUrls[item.Key] || null)}
														style={{ cursor: "pointer" }}
													/>
												) : isImageKey(item.Key) ? (
													<div className="thumb-placeholder thumb-gallery">🖼️</div>
												) : (
													<div className="thumb-placeholder thumb-gallery">{getFileIcon(item.Key)}</div>
												)}
											</div>
											<div className="gallery-key">{item.Key}</div>
											<div className="gallery-meta">Parent: {folderParts.parent}<br />Sub-folder: {folderParts.subfolder}</div>
											<div className="action-buttons">
												<button type="button" className="icon-btn secondary" onClick={() => handleViewOne(item.Key)} title="View">👁</button>
												<button type="button" className="icon-btn secondary" onClick={() => handleDownloadOne(item.Key)} title="Download">⬇</button>
												<button type="button" className="icon-btn danger" onClick={() => deleteSingleKey(item.Key)} title="Delete">🗑</button>
											</div>
										</div>
									);
								})
							) : <div className="gallery-empty">No files found.</div>}
						</div>
				</div>

				<div className="card">
					<div className="card-head">
						<h2>Connection Settings</h2>
						<button type="button" className="toggle-btn secondary" aria-expanded={false} onClick={() => document.getElementById("configBody")?.classList.toggle("hidden")}>v</button>
					</div>
					<div id="configBody" className="hidden">
						<div className="form-grid">
							<div className="field-card">
								<label htmlFor="endpoint">S3 Endpoint</label>
								<input id="endpoint" type="text" value={settings.endpoint} onChange={(event) => setSettings((prev) => ({ ...prev, endpoint: event.target.value }))} />
							</div>
							<div className="field-card">
								<label htmlFor="bucket">Bucket Name</label>
								<input id="bucket" type="text" value={settings.bucket} onChange={(event) => setSettings((prev) => ({ ...prev, bucket: event.target.value }))} />
							</div>
							<div className="field-card">
								<label htmlFor="region">Region</label>
								<input id="region" type="text" value={settings.region} onChange={(event) => setSettings((prev) => ({ ...prev, region: event.target.value }))} />
							</div>
							<div className="field-card">
								<label htmlFor="prefix">Folder / Prefix (optional)</label>
								<input id="prefix" type="text" placeholder="example: reports/" value={settings.prefix} onChange={(event) => setSettings((prev) => ({ ...prev, prefix: event.target.value }))} />
							</div>
							<div className="field-card">
								<label htmlFor="accessKey">R2 Access Key ID (S3 Access Id)</label>
								<input id="accessKey" type="text" value={settings.accessKey} onChange={(event) => setSettings((prev) => ({ ...prev, accessKey: event.target.value }))} />
							</div>
							<div className="field-card">
								<label htmlFor="secretKey">R2 Secret Access Key (S3 Secret)</label>
								<input id="secretKey" type="password" value={settings.secretKey} onChange={(event) => setSettings((prev) => ({ ...prev, secretKey: event.target.value }))} />
							</div>
						</div>
						<div className="hint">
							Browser upload needs CORS on R2 bucket and temporarily uses your keys in browser.
							For production, use a backend that returns pre-signed URLs. Cloudflare API token (cfat_) is not used for S3 upload/list/download.
						</div>
					</div>
					<div id="status" className={statusKind === "error" ? "error" : statusKind === "ok" ? "ok" : ""}>{status || ""}</div>
				</div>				

				<div className={`modal-backdrop ${showConfirm ? "" : "hidden"}`} role="dialog" aria-modal="true">
					<div className="modal-box">
						<h3 className="modal-title">Confirm Action</h3>
						<p className="modal-text">{confirmText}</p>
						<div className="modal-actions">
							<button type="button" className="secondary" onClick={() => setShowConfirm(false)}>Cancel</button>
							<button type="button" className="danger" onClick={() => { if (confirmAction) { void confirmAction(); } }}>Confirm</button>
						</div>
					</div>
				</div>

				<div className={`delete-loader ${showDeleteLoader ? "" : "hidden"}`} aria-live="polite" aria-busy="true">
					<div className="loader-box">
						<div className="spinner" aria-hidden="true" />
						<span>{deleteLoaderText}</span>
					</div>
				</div>

				<div className={`thumb-modal-backdrop ${thumbModalSrc ? "" : "hidden"}`} onClick={() => setThumbModalSrc(null)}>
					<img className="thumb-modal-img" src={thumbModalSrc || ""} alt="Preview" />
				</div>
			</div>
		</div>
	);
}
