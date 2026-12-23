import { useEffect, useRef, useState } from "react";
import { getLocalEntries, invalidateEntryCache, publishEntryCache, type EntryCache } from "./entryCache";
import "../styles/Clipboard.css";

type PosePromptEntry = {
	id: number;
	title: string | null;
	content: string | null;
	updated_at: string;
	order: number;
	pinned: boolean;
};

const JSON_SOURCE_URL = "/pose-prompt/entries.json";

export type PosePromptCache = EntryCache<PosePromptEntry>;

const mapPosePromptEntries = (rawData: unknown): PosePromptEntry[] => {
	if (!Array.isArray(rawData)) return [];

	return rawData.map((item, index) => {
		const record = typeof item === "object" && item !== null
			? item as Record<string, unknown>
			: {};

		const id = Number(record.id);
		const order = Number(record.order);
		const titleValue = record.title;
		const contentValue = record.content;
		const updatedAtValue = record.updated_at;

		return {
			id: Number.isFinite(id) ? id : index + 1,
			title: typeof titleValue === "string" ? titleValue : null,
			content: typeof contentValue === "string" ? contentValue : null,
			updated_at: typeof updatedAtValue === "string" ? updatedAtValue : new Date().toISOString(),
			order: Number.isFinite(order) ? order : index + 1,
			pinned: Number(record.pinned) === 1,
		};
	});
};

const sortPoseEntries = (list: PosePromptEntry[]) =>
	[...list].sort(
		(a, b) =>
			(b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.order - a.order || b.id - a.id,
	);

const loadLocalEntries = (cache: PosePromptCache) => getLocalEntries(cache, async () => {
	const res = await fetch(JSON_SOURCE_URL, { cache: "no-store" });
	const text = await res.text();

	let jsonData: unknown;
	try {
		jsonData = JSON.parse(text);
	} catch {
		throw new Error(`Invalid JSON from local file: ${text.substring(0, 50)}`);
	}

	if (!res.ok) {
		throw new Error(`${res.status} Error loading from local JSON`);
	}

	return mapPosePromptEntries(jsonData);
});

const ENVIRONMENT = import.meta.env.VITE_ENVIRONMENT?.trim() || "production";
const API_SOURCE_URL = "/api/pose-prompt";
const isLocalMode = ENVIRONMENT === "local";
const SYSTEM: 0 | 1 = isLocalMode ? 0 : 1;

type PosePromptProps = {
	embedded?: boolean;
	cache: PosePromptCache;
};

export function PosePrompt({ embedded, cache }: PosePromptProps) {
	const [rows, setRows] = useState<PosePromptEntry[]>(() => cache.entries ?? []);
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [title, setTitle] = useState("");
	const [content, setContent] = useState("");
	const [status, setStatus] = useState("");
	const [statusKind, setStatusKind] = useState("");
	const [updatedAt, setUpdatedAt] = useState("Not saved");
	const [formTitle, setFormTitle] = useState("New Entry");
	const [draggedItem, setDraggedItem] = useState<number | null>(null);
	const [showEditorFields, setShowEditorFields] = useState(true);
	const [copiedSentenceMemory, setCopiedSentenceMemory] = useState<Record<string, number[]>>({});
	const [splitSize, setSplitSize] = useState(1);
	const [splitGroups, setSplitGroups] = useState<string[][]>([]);
	const [copiedSplitGroups, setCopiedSplitGroups] = useState<number[]>([]);
	const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
	const selectedIdRef = useRef<number | null>(null);
	const listRequestRef = useRef(0);
	const formDirtyRef = useRef(false);

	useEffect(() => {
		const syncEntries = (data: PosePromptEntry[]) => {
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

	const autoResizeContentTextarea = () => {
		const textarea = contentTextareaRef.current;
		if (!textarea) return;
		textarea.style.height = "auto";
		textarea.style.height = `${textarea.scrollHeight}px`;
	};

	useEffect(() => {
		autoResizeContentTextarea();
	}, [content, showEditorFields]);

	useEffect(() => {
		const handleResize = () => {
			autoResizeContentTextarea();
		};

		window.addEventListener("resize", handleResize);
		return () => {
			window.removeEventListener("resize", handleResize);
		};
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

	const fetchList = async (options: { force?: boolean; selectId?: number | null; preserveForm?: boolean } = {}) => {
		const request = ++listRequestRef.current;
		const version = cache.version;
		setStatusMessage("Loading...", "");
		try {
			let data = options.force ? null : cache.entries;
			if (data === null) {
				if (SYSTEM === 0) {
					data = [...await loadLocalEntries(cache)];
				} else {
					const res = await fetch(API_SOURCE_URL, { cache: "no-store" });
					const jsonData = await res.json();
					if (!res.ok) throw new Error(jsonData.error || "Failed to load entries");
					if (!Array.isArray(jsonData)) throw new Error("Invalid pose prompt entries from API");
					data = jsonData;
				}
				data = sortPoseEntries(data);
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
			setStatusMessage(message, "error");
			return false;
		}
	};

	const selectRowById = (id: number, sourceRows = rows) => {
		const row = sourceRows.find((r) => r.id === id);
		if (!row) return;
		if (row.id !== selectedIdRef.current) {
			setSplitGroups([]);
			setCopiedSplitGroups([]);
		}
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
		setSplitGroups([]);
		setCopiedSplitGroups([]);
		setUpdatedAt("Not saved");
		setFormTitle("New Entry");
	};

	const addEntry = async () => {
		setStatusMessage("Adding...", "");
		try {
			let data: PosePromptEntry;
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries(cache);
				const newId = Math.max(...source.map((r) => r.id), 0) + 1;
				const newOrder = Math.max(...source.map((r) => r.order || 0), 0) + 1;
				data = {
					id: newId,
					title: title || null,
					content: content || null,
					updated_at: new Date().toISOString(),
					order: newOrder,
					pinned: false,
				};
				source.push(data);
			} else {
				const res = await fetch(API_SOURCE_URL, {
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
			let data: PosePromptEntry;
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries(cache);
				const entry = source.find((r) => r.id === selectedId);
				if (!entry) throw new Error("Entry not found");
				entry.title = title || null;
				entry.content = content || null;
				entry.updated_at = new Date().toISOString();
				data = entry;
			} else {
				const res = await fetch(`${API_SOURCE_URL}/${selectedId}`, {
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
		if (!confirm("Delete this pose prompt entry?")) return;

		setStatusMessage("Deleting...", "");
		try {
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries(cache);
				const index = source.findIndex((r) => r.id === selectedId);
				if (index === -1) throw new Error("Entry not found");
				source.splice(index, 1);
			} else {
				const res = await fetch(`${API_SOURCE_URL}/${selectedId}`, {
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

	const togglePin = async (row: PosePromptEntry) => {
		const nextPinned = !row.pinned;
		try {
			invalidateEntryCache(cache);
			if (SYSTEM === 0) {
				const source = await loadLocalEntries(cache);
				const entry = source.find((r) => r.id === row.id);
				if (!entry) throw new Error("Entry not found");
				entry.pinned = nextPinned;
			} else {
				const res = await fetch(`${API_SOURCE_URL}/${row.id}`, {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						title: row.title,
						content: row.content,
						pinned: nextPinned,
					}),
				});
				const jsonData = await res.json();
				if (!res.ok) throw new Error(jsonData.error || "Failed to update pin");
			}

			invalidateEntryCache(cache);
			if (await fetchList({ force: true, preserveForm: true })) {
				setStatusMessage(nextPinned ? "Pinned." : "Unpinned.", "ok");
			}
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

	const copySentence = async (sentence: string, index: number) => {
		try {
			await navigator.clipboard.writeText(sentence);
			const memoryKey = selectedId !== null
				? `id:${selectedId}`
				: `title:${title.trim().toLowerCase() || "draft"}`;
			setCopiedSentenceMemory((prev) => {
				const current = prev[memoryKey] || [];
				if (current.includes(index)) {
					return prev;
				}
				return {
					...prev,
					[memoryKey]: [...current, index],
				};
			});
			setStatusMessage("Sentence copied.", "ok");
		} catch {
			setStatusMessage("Clipboard access is blocked by the browser.", "error");
		}
	};

	const splitLinesList = () => {
		const perGroup = Number.isFinite(splitSize) ? Math.max(1, Math.floor(splitSize)) : 1;
		const points = parseCompletedSentences(content);

		if (points.length === 0) {
			setSplitGroups([]);
			setCopiedSplitGroups([]);
			setStatusMessage("No points found to split.", "error");
			return;
		}

		const nextGroups: string[][] = [];
		for (let index = 0; index < points.length; index += perGroup) {
			nextGroups.push(points.slice(index, index + perGroup));
		}

		setSplitGroups(nextGroups);
		setCopiedSplitGroups([]);
		setStatusMessage(`Split lines list created (${nextGroups.length}).`, "ok");
	};

	const copySplitGroup = async (group: string[], groupIndex: number) => {
		try {
			const payload = group.map((line, index) => `${index + 1}. ${line}`).join("\n");
			await navigator.clipboard.writeText(payload);
			setCopiedSplitGroups((prev) => (prev.includes(groupIndex) ? prev : [...prev, groupIndex]));
			setStatusMessage("Split block copied.", "ok");
		} catch {
			setStatusMessage("Clipboard access is blocked by the browser.", "error");
		}
	};

	const undoSentenceStrike = (index: number) => {
		const memoryKey = selectedId !== null
			? `id:${selectedId}`
			: `title:${title.trim().toLowerCase() || "draft"}`;
		setCopiedSentenceMemory((prev) => {
			const current = prev[memoryKey] || [];
			if (!current.includes(index)) {
				return prev;
			}
			const nextIndexes = current.filter((item) => item !== index);
			return {
				...prev,
				[memoryKey]: nextIndexes,
			};
		});
		setStatusMessage("Sentence unmarked.", "ok");
	};

	const parseCompletedSentences = (value: string) => {
		const normalized = value.replace(/\r\n/g, "\n").trim();
		if (!normalized) return [] as string[];

		const indexedPattern = /(?:^|\n)\s*\d+\.\s*[\s\S]*?(?=(?:\n\s*\d+\.\s)|$)/g;
		const indexedMatches = normalized.match(indexedPattern);
		if (indexedMatches && indexedMatches.length > 0) {
			return indexedMatches
				.map((block) => block.replace(/^\s*\d+\.\s*/, "").trim())
				.filter(Boolean);
		}

		const lineBlocks = normalized
			.split(/\n+/)
			.map((line) => line.trim())
			.filter(Boolean);

		const sentenceBlocks = lineBlocks.flatMap((line) => {
			const matches = line.match(/[^.!?]+[.!?]+(?:["')\]]+)?/g);
			if (matches && matches.length > 0) {
				return matches.map((sentence) => sentence.trim()).filter(Boolean);
			}
			return [line];
		});

		return sentenceBlocks;
	};

	const completedSentences = parseCompletedSentences(content);
	const activeMemoryKey = selectedId !== null
		? `id:${selectedId}`
		: `title:${title.trim().toLowerCase() || "draft"}`;
	const copiedSentenceIndexes = new Set(copiedSentenceMemory[activeMemoryKey] || []);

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
			if (rows[draggedIndex].pinned !== rows[targetIndex].pinned) {
				setStatusMessage("Drag within pinned or unpinned entries only.", "error");
				setDraggedItem(null);
				return;
			}

			const newRows = [...rows];
			const [removed] = newRows.splice(draggedIndex, 1);
			newRows.splice(targetIndex, 0, removed);
			const reordered = newRows.map((row, index) => ({ ...row, order: newRows.length - index }));
			setRows(reordered);
			updateRowOrders(reordered);
		}

		setDraggedItem(null);
	};

	const updateRowOrders = async (updatedRows: PosePromptEntry[]) => {
		invalidateEntryCache(cache);
		try {
			if (SYSTEM === 0) {
				const source = await loadLocalEntries(cache);
				for (const [index, row] of updatedRows.entries()) {
					const entry = source.find((item) => item.id === row.id);
					if (!entry) throw new Error("Entry not found");
					entry.order = updatedRows.length - index;
				}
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
						<h1 className="page-title">Pose Prompt Workspace</h1>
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
								<div className="empty-state">No pose prompt entries yet.</div>
							) : (
								rows.map((row) => (
									<div
										key={row.id}
										role="button"
										tabIndex={0}
										className={`item ${row.pinned ? "pinned" : ""} ${selectedId === row.id ? "active" : ""} ${draggedItem === row.id ? "dragging" : ""}`}
										draggable
										onDragStart={() => handleDragStart(row.id)}
										onDragOver={handleDragOver}
										onDrop={() => handleDrop(row.id)}
										onClick={() => selectRowById(row.id)}
										onKeyDown={(e) => {
											if (e.key === "Enter") selectRowById(row.id);
										}}
									>
										<div className="item-title">{row.title || "(untitled)"}</div>
										<button
											type="button"
											className={`item-pin-btn ${row.pinned ? "pinned" : ""}`}
											title={row.pinned ? "Unpin" : "Pin"}
											aria-label={row.pinned ? "Unpin entry" : "Pin entry"}
											aria-pressed={row.pinned}
											onClick={(e) => {
												e.stopPropagation();
												togglePin(row);
											}}
										>
											{row.pinned ? "\u2605" : "\u2606"}
										</button>
									</div>
								))
							)}
						</div>
					</aside>

					<section className="panel right">
						<div className="form-header">
							<strong className="form-title">{formTitle}</strong>
							<div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
								<button
									type="button"
									className="btn secondary"
									onClick={() => setShowEditorFields((prev) => !prev)}
								>
									{showEditorFields ? "Hide Fields" : "Show Fields"}
								</button>
								<span className="chip">{updatedAt}</span>
							</div>
						</div>

						<div className="form">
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

							{showEditorFields ? (
								<>
									<div className="editor-fields">
										<div className="form-group">
											<label htmlFor="pose-prompt-title">Title</label>
											<input
												id="pose-prompt-title"
												type="text"
												placeholder="Optional title"
												value={title}
												onChange={(e) => {
													formDirtyRef.current = true;
													setTitle(e.target.value);
												}}
											/>
										</div>

										<div className="form-group form-group-content">
											<label htmlFor="pose-prompt-content">Content</label>
											<textarea
												id="pose-prompt-content"
												ref={contentTextareaRef}
												placeholder="Paste or write content here..."
												value={content}
												onChange={(e) => {
													formDirtyRef.current = true;
													setContent(e.target.value);
													setSplitGroups([]);
													setCopiedSplitGroups([]);
												}}
												onInput={autoResizeContentTextarea}
											/>
										</div>

										<div className="split-tools">
											<input
												type="number"
												min={1}
												step={1}
												className="split-input"
												value={splitSize}
												onChange={(e) => setSplitSize(Number(e.target.value) || 1)}
												aria-label="Rows per split block"
											/>
											<button
												type="button"
												className="btn secondary split-btn"
												onClick={splitLinesList}
											>
												Split Lines List
											</button>
										</div>
									</div>
								</>
							) : null}

							{splitGroups.length > 0 ? (
								<div className="sentence-list" aria-label="Split lines list">
									{splitGroups.map((group, groupIndex) => (
										<div key={`split-group-${groupIndex}`} className={`sentence-item ${copiedSplitGroups.includes(groupIndex) ? "copied" : ""}`}>
											<div className="split-group-lines">
												{group.map((line, lineIndex) => (
													<div key={`split-line-${groupIndex}-${lineIndex}`} className="sentence-text">
														{`${lineIndex + 1}. ${line}`}
													</div>
												))}
											</div>
											<button
												type="button"
												className="btn secondary split-group-copy-btn"
												onClick={() => copySplitGroup(group, groupIndex)}
											>
												Copy List
											</button>
											<hr className="sentence-divider" />
										</div>
									))}
								</div>
							) : null}

							{completedSentences.length > 0 ? (
								<div className="sentence-list" aria-label="Completed sentences">
									{completedSentences.map((sentence, index) => (
										<div key={`${sentence}-${index}`} className={`sentence-item ${copiedSentenceIndexes.has(index) ? "copied" : ""}`}>
											<div className="sentence-row">
												<div className="sentence-text">{`${index + 1}. ${sentence}`}</div>
												{copiedSentenceIndexes.has(index) ? (
													<button
														type="button"
														className="btn secondary sentence-copy-btn"
														onClick={() => undoSentenceStrike(index)}
													>
														Undo
													</button>
												) : (
													<button
														type="button"
														className="btn secondary sentence-copy-btn"
														onClick={() => copySentence(sentence, index)}
													>
														Copy
													</button>
												)}
											</div>
											<hr className="sentence-divider" />
										</div>
									))}
								</div>
							) : null}

							<div className={`status ${statusKind}`}>{status}</div>
						</div>
					</section>
				</div>
			</div>
		</div>
	);
}
