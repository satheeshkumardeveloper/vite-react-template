import { useEffect, useRef, useState } from "react";
import { getLocalEntries, invalidateEntryCache, publishEntryCache, type EntryCache } from "./entryCache";
import "../styles/Clipboard.css";

type ClipboardEntry = {
	id: number;
	title: string | null;
	content: string | null;
	updated_at: string;
	order: number;
};

export type ClipboardCache = EntryCache<ClipboardEntry>;

const ENVIRONMENT = import.meta.env.VITE_ENVIRONMENT?.trim() || "production";
const JSON_SOURCE_URL = "/clipboard/entries.json";
const API_SOURCE_URL = "/api/clipboard";
const isLocalMode = ENVIRONMENT === "local";
const SYSTEM: 0 | 1 = isLocalMode ? 0 : 1;

type ClipboardProps = {
	embedded?: boolean;
	cache: ClipboardCache;
};

export function Clipboard({ embedded, cache }: ClipboardProps) {
	const [rows, setRows] = useState<ClipboardEntry[]>(() => cache.entries ?? []);
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [title, setTitle] = useState("");
	const [content, setContent] = useState("");
	const [status, setStatus] = useState("");
	const [statusKind, setStatusKind] = useState("");
	const [updatedAt, setUpdatedAt] = useState("Not saved");
	const [formTitle, setFormTitle] = useState("New Entry");
	const [draggedItem, setDraggedItem] = useState<number | null>(null);
	const selectedIdRef = useRef<number | null>(null);
	const listRequestRef = useRef(0);
	const formDirtyRef = useRef(false);

	useEffect(() => {
		const syncEntries = (data: ClipboardEntry[]) => {
			setRows(data);
			const id = selectedIdRef.current;
			if (id === null) return;
			if (!data.some((row) => row.id === id)) {
				if (formDirtyRef.current) setStatusMessage("The selected entry was removed; copy your unsaved edits.", "error");
				else clearForm();
			} else if (!formDirtyRef.current) {
				selectRowById(id, data);
			}
		};
		cache.listeners.add(syncEntries);
		fetchList();
		return () => {
			cache.listeners.delete(syncEntries);
			listRequestRef.current += 1;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const formatDate = (value: string | null | undefined) => {
		if (!value) return "Not saved";
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return String(value);
		return `Updated ${date.toLocaleString()}`;
	};

	const setStatusMessage = (message: string, kind: string = "") => {
		setStatus(message);
		setStatusKind(kind);
	};

	const loadLocalEntries = () => getLocalEntries(cache, async () => {
		const res = await fetch(JSON_SOURCE_URL, { cache: "no-store" });
		if (!res.ok) throw new Error(`${res.status} Error loading from local JSON`);
		const data: unknown = await res.json();
		if (!Array.isArray(data)) throw new Error("Invalid clipboard entries in local JSON");
		return data as ClipboardEntry[];
	});

	const fetchList = async (options: { force?: boolean; selectId?: number | null; preserveForm?: boolean } = {}) => {
		const request = ++listRequestRef.current;
		const version = cache.version;
		setStatusMessage("Loading...", "");
		try {
			let data = options.force ? null : cache.entries;
			if (data === null) {
				if (SYSTEM === 0) {
					data = [...await loadLocalEntries()];
				} else {
					const res = await fetch(API_SOURCE_URL, { cache: "no-store" });
					const jsonData = await res.json();
					if (!res.ok) throw new Error(jsonData.error || "Failed to load entries");
					if (!Array.isArray(jsonData)) throw new Error("Invalid clipboard entries from API");
					data = jsonData;
				}
				if (request !== listRequestRef.current || version !== cache.version) return false;
				publishEntryCache(cache, data);
			}
			if (request !== listRequestRef.current || version !== cache.version) return false;
			setRows(data);
			if (!options.preserveForm) {
				const id = options.selectId !== undefined ? options.selectId : selectedIdRef.current ?? data[0]?.id ?? null;
				if (id !== null && data.some((row) => row.id === id)) selectRowById(id, data);
				else clearForm();
			} else if (selectedIdRef.current !== null && !data.some((row) => row.id === selectedIdRef.current)) {
				if (formDirtyRef.current) {
					setStatusMessage("The selected entry was removed; copy your unsaved edits.", "error");
					return false;
				}
				clearForm();
			}
			setStatusMessage("Loaded.", "ok");
			return true;
		} catch (error) {
			if (request !== listRequestRef.current || version !== cache.version) return false;
			const message = error instanceof Error ? error.message : String(error);
			console.error("Load entries error:", message);
			setStatusMessage(message, "error");
			return false;
		}
	};

	const selectRowById = (id: number, sourceRows = rows) => {
		const row = sourceRows.find((r) => r.id === id);
		if (!row) return;
		selectedIdRef.current = row.id;
		formDirtyRef.current = false;
		setSelectedId(row.id);
		setTitle(row.title || "");
		setContent(row.content || "");
		setUpdatedAt(formatDate(row.updated_at));
		setFormTitle(`Editing #${row.id}`);
	};

	const clearForm = () => {
		selectedIdRef.current = null;
		formDirtyRef.current = false;
		setSelectedId(null);
		setTitle("");
		setContent("");
		setUpdatedAt("Not saved");
		setFormTitle("New Entry");
	};

	const addEntry = async () => {
		setStatusMessage("Adding...", "");
		try {
			let data: ClipboardEntry;
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries();
				const newId = Math.max(...source.map((r) => r.id), 0) + 1;
				const newOrder = Math.max(...source.map((r) => r.order || 0), 0) + 1;
				data = {
					id: newId,
					title: title || null,
					content: content || null,
					updated_at: new Date().toISOString(),
					order: newOrder,
				};
				source.unshift(data);
			} else {
				const res = await fetch("/api/clipboard", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						title: title || null,
						content: content || null,
					}),
				});
				const jsonData = await res.json();
				if (!res.ok) throw new Error(jsonData.error || "Failed to add entry");
				data = jsonData;
			}

			invalidateEntryCache(cache);
			if (await fetchList({ force: true, selectId: data.id })) setStatusMessage("Added successfully.", "ok");
		} catch (error) {
			invalidateEntryCache(cache);
			await fetchList({ force: true, preserveForm: true });
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(message, "error");
		}
	};

	const updateEntry = async () => {
		if (!selectedId) {
			setStatusMessage("Select an entry to update.", "error");
			return;
		}

		setStatusMessage("Updating...", "");
		try {
			let data: ClipboardEntry;
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries();
				const entry = source.find((r) => r.id === selectedId);
				if (!entry) throw new Error("Entry not found");
				entry.title = title || null;
				entry.content = content || null;
				entry.updated_at = new Date().toISOString();
				data = entry;
			} else {
				const res = await fetch(`/api/clipboard/${selectedId}`, {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						title: title || null,
						content: content || null,
					}),
				});
				const jsonData = await res.json();
				if (!res.ok) throw new Error(jsonData.error || "Failed to update entry");
				data = jsonData;
			}

			invalidateEntryCache(cache);
			if (await fetchList({ force: true, selectId: data.id })) setStatusMessage("Updated successfully.", "ok");
		} catch (error) {
			invalidateEntryCache(cache);
			await fetchList({ force: true, preserveForm: true });
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(message, "error");
		}
	};

	const deleteEntry = async () => {
		if (!selectedId) {
			setStatusMessage("Select an entry to delete.", "error");
			return;
		}
		if (!confirm("Delete this clipboard entry?")) return;

		setStatusMessage("Deleting...", "");
		try {
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries();
				const index = source.findIndex((r) => r.id === selectedId);
				if (index === -1) throw new Error("Entry not found");
				source.splice(index, 1);
			} else {
				const res = await fetch(`/api/clipboard/${selectedId}`, {
					method: "DELETE",
				});
				const jsonData = await res.json();
				if (!res.ok) throw new Error(jsonData.error || "Failed to delete entry");
			}

			clearForm();
			invalidateEntryCache(cache);
			if (await fetchList({ force: true, selectId: null })) setStatusMessage("Deleted successfully.", "ok");
		} catch (error) {
			invalidateEntryCache(cache);
			await fetchList({ force: true, preserveForm: true });
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(message, "error");
		}
	};

	const copyContent = async () => {
		try {
			await navigator.clipboard.writeText(content || "");
			setStatusMessage("Content copied.", "ok");
		} catch {
			setStatusMessage("Clipboard access is blocked by the browser.", "error");
		}
	};

	const handleDragStart = (id: number) => {
		setDraggedItem(id);
	};

	const handleDragOver = (e: React.DragEvent) => {
		e.preventDefault();
		e.dataTransfer.dropEffect = "move";
	};

	const handleDrop = (targetId: number) => {
		if (!draggedItem || draggedItem === targetId) {
			setDraggedItem(null);
			return;
		}

		const draggedIndex = rows.findIndex((r) => r.id === draggedItem);
		const targetIndex = rows.findIndex((r) => r.id === targetId);

		if (draggedIndex !== -1 && targetIndex !== -1) {
			const newRows = [...rows];
			const [removed] = newRows.splice(draggedIndex, 1);
			newRows.splice(targetIndex, 0, removed);
			setRows(newRows);
			updateRowOrders(newRows);
		}

		setDraggedItem(null);
	};

	const updateRowOrders = async (updatedRows: ClipboardEntry[]) => {
		invalidateEntryCache(cache);
		try {
			if (SYSTEM === 0) {
				const source = await loadLocalEntries();
				for (const [index, row] of updatedRows.entries()) {
					const entry = source.find((item) => item.id === row.id);
					if (!entry) throw new Error("Entry not found");
					entry.order = updatedRows.length - index;
				}
				source.sort((a, b) => b.order - a.order || b.id - a.id);
			} else {
				for (const [index, row] of updatedRows.entries()) {
					const response = await fetch(`${API_SOURCE_URL}/${row.id}`, {
						method: "PUT",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ title: row.title, content: row.content, order: updatedRows.length - index }),
					});
					if (!response.ok) throw new Error(`Failed to update order (${response.status})`);
				}
			}
			invalidateEntryCache(cache);
			await fetchList({ force: true, preserveForm: true });
		} catch (error) {
			invalidateEntryCache(cache);
			await fetchList({ force: true, preserveForm: true });
			const message = error instanceof Error ? error.message : String(error);
			setStatusMessage(`${message}. Some entries may have changed; refresh to retry.`, "error");
		}
	};

	return (
		<div className={`clipboard-wrapper ${embedded ? "embedded" : ""}`}>
			<div className="clipboard-container">
				<header className="page-head">
					<div>
						<h1 className="page-title">Clipboard Workspace</h1>
						<p className="page-sub">Editing workspace with add, update, delete and copy actions.</p>
						<small style={{ marginTop: "8px", display: "block", color: "#8f9aaa" }}>
							Mode: <strong>{isLocalMode ? "Local JSON File" : "Production API"}</strong>
							{isLocalMode ? " - edits stay in memory until logout or reload." : null}
						</small>
					</div>
				</header>

				<div className="shell">
					<aside className="panel left">
						<div className="toolbar">
							<button type="button" className="btn secondary" onClick={() => {
								invalidateEntryCache(cache);
								void fetchList({ force: true, preserveForm: true });
							}}>
								Refresh
							</button>
							<button type="button" className="btn primary" onClick={clearForm}>
								New
							</button>
						</div>

						<div className="list">
							{rows.length === 0 ? (
								<div className="empty-state">No clipboard entries yet.</div>
							) : (
								rows.map((row) => (
									<button
										key={row.id}
										type="button"
										className={`item ${selectedId === row.id ? "active" : ""} ${draggedItem === row.id ? "dragging" : ""}`}
										draggable
										onDragStart={() => handleDragStart(row.id)}
										onDragOver={handleDragOver}
										onDrop={() => handleDrop(row.id)}
										onClick={() => selectRowById(row.id)}
									>
										<div className="item-title">{row.title || "(untitled)"}</div>
									</button>
								))
							)}
						</div>
					</aside>

					<section className="panel right">
						<div className="form-header">
							<strong className="form-title">{formTitle}</strong>
							<span className="chip">{updatedAt}</span>
						</div>

						<div className="form">
							<div className="form-group">
								<label htmlFor="clipboard-title">Title</label>
								<input
									id="clipboard-title"
									type="text"
									placeholder="Optional title"
									value={title}
									onChange={(e) => {
										formDirtyRef.current = true;
										setTitle(e.target.value);
									}}
								/>
							</div>

							<div className="form-group">
								<label htmlFor="clipboard-content">Content</label>
								<textarea
									id="clipboard-content"
									placeholder="Paste or write content here..."
									value={content}
									onChange={(e) => {
										formDirtyRef.current = true;
										setContent(e.target.value);
									}}
								/>
							</div>

							<div className="actions">
								<button type="button" className="btn primary" onClick={addEntry}>
									Add
								</button>
								<button type="button" className="btn secondary" onClick={updateEntry}>
									Update
								</button>
								<button type="button" className="btn danger" onClick={deleteEntry}>
									Delete
								</button>
								<button type="button" className="btn secondary" onClick={copyContent}>
									Copy
								</button>
							</div>

							<div className={`status ${statusKind}`}>{status}</div>
						</div>
					</section>
				</div>
			</div>
		</div>
	);
}
