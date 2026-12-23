import { useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ImageCloud } from "./ImageCloud";
import { ImagePrompt } from "./ImagePrompt";
import { ImagePromptHistory } from "./ImagePromptHistory";
import { InstructionManagement } from "./InstructionManagement";
import { Clipboard, type ClipboardCache } from "./Clipboard";
import { PosePrompt, type PosePromptCache } from "./PosePrompt";
import { Files, type FilesCache } from "./Files";
import { AIChat } from "./AIChat";
import { PromptEditor } from "./PromptEditor";
import { AIPromptEditor } from "./AIPromptEditor";
import { OCRAI } from "./OCRAI.tsx";
import "../styles/Dashboard.css";

type DashboardProps = {
	activeView: "dashboard" | "image-prompt" | "image-cloud" | "history" | "instruction" | "clipboard" | "pose-prompt" | "files" | "ai-chat" | "prompt-editor" | "ai-prompt-editor" | "ocr-ai";
	onNavigate: (view: "dashboard" | "image-prompt" | "image-cloud" | "history" | "instruction" | "clipboard" | "pose-prompt" | "files" | "ai-chat" | "prompt-editor" | "ai-prompt-editor" | "ocr-ai") => void;
};

function ImageToPromptMenu({ activeView, onNavigate, mobile = false }: DashboardProps & { mobile?: boolean }) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const active = activeView === "image-prompt" || activeView === "image-cloud";
	const panelId = mobile ? "mobile-image-to-prompt-menu" : "image-to-prompt-menu";

	return (
		<div
			className={mobile ? "mobile-image-to-prompt" : "nav-item nav-item--dropdown image-to-prompt"}
			onMouseEnter={() => {
				if (!mobile) setOpen(true);
			}}
			onMouseLeave={() => {
				if (!mobile) setOpen(false);
			}}
			onFocus={(event) => {
				if (!mobile && !event.currentTarget.contains(event.relatedTarget)) setOpen(true);
			}}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape" && open) {
					event.preventDefault();
					setOpen(false);
					triggerRef.current?.focus();
				}
			}}
		>
			<button
				ref={triggerRef}
				type="button"
				className={mobile
					? `mobile-nav-button${active ? " mobile-nav-button--active" : ""}`
					: `nav-trigger${active ? " nav-item--active" : ""}`}
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				onClick={mobile ? () => setOpen((previous) => !previous) : undefined}
			>
				Image-to-Prompt
			</button>
			{open && (
				<div id={panelId} className={mobile ? "mobile-image-to-prompt-panel" : "dropdown-panel image-to-prompt-panel"}>
					{([
						["image-prompt", "G-Prompt"],
						["image-cloud", "CloudFlare"],
					] as const).map(([view, label]) => (
						<button
							key={view}
							type="button"
							className={activeView === view ? "dropdown-link active" : "dropdown-link"}
							aria-current={activeView === view ? "page" : undefined}
							onClick={() => {
								setOpen(false);
								onNavigate(view);
							}}
						>
							{label}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

export function Dashboard({ activeView, onNavigate }: DashboardProps) {
	const { logout } = useAuth();
	const [filesCache] = useState<FilesCache>(() => ({
		folders: null,
		filesByFolder: new Map(),
		selectedFolder: "",
		showFiles: false,
		version: 0,
	}));
	const [clipboardCache] = useState<ClipboardCache>(() => ({
		entries: null, localEntries: null, localLoad: null, listeners: new Set(), version: 0,
	}));
	const [posePromptCache] = useState<PosePromptCache>(() => ({
		entries: null, localEntries: null, localLoad: null, listeners: new Set(), version: 0,
	}));

	const handleLogout = () => {
		logout();
	};

	return (
		<div className="dashboard-container">
			<header className="dashboard-header">
				<div className="brand-block">
					<div className="brand-mark">U</div>
					<div>
						<span className="eyebrow">Workspace</span>
						<h1>Welcome</h1>
					</div>
				</div>

				<nav className="mega-menu" aria-label="Main navigation">
					<button
						type="button"
						className={activeView === "dashboard" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("dashboard")}
					>
						<span>Home</span>
					</button>
					<ImageToPromptMenu activeView={activeView} onNavigate={onNavigate} />
					<button
						type="button"
						className={activeView === "ai-chat" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("ai-chat")}
					>
						<span>AI-Chat</span>
					</button>
					<button
						type="button"
						className={activeView === "history" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("history")}
					>
						<span>History</span>
					</button>
					<button
						type="button"
						className={activeView === "files" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("files")}
					>
						<span>Files</span>
					</button>
					<button
						type="button"
						className={activeView === "clipboard" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("clipboard")}
					>
						<span>Clipboard</span>
					</button>
					<button
						type="button"
						className={activeView === "pose-prompt" ? "nav-item nav-item--active" : "nav-item"}
						onClick={() => onNavigate("pose-prompt")}
					>
						<span>Pose-Prompt</span>
					</button>
					<div className="nav-item nav-item--dropdown">
						<button type="button" className="nav-trigger">
							<span>Master</span>
						</button>
						<div className="dropdown-panel dropdown-panel--master">
							<div className="dropdown-section">
								<button
									type="button"
									className={activeView === "instruction" ? "dropdown-link active" : "dropdown-link"}
									onClick={() => onNavigate("instruction")}
								>
									Instruction Management
								</button>
								<button
									type="button"
									className={activeView === "prompt-editor" ? "dropdown-link active" : "dropdown-link"}
									onClick={() => onNavigate("prompt-editor")}
								>
									Prompt Editor
								</button>
								<button
									type="button"
									className={activeView === "ai-prompt-editor" ? "dropdown-link active" : "dropdown-link"}
									onClick={() => onNavigate("ai-prompt-editor")}
								>
									AI-Prompt Editor
								</button>
								<button
									type="button"
									className={activeView === "ocr-ai" ? "dropdown-link active" : "dropdown-link"}
									onClick={() => onNavigate("ocr-ai")}
								>
									OCR AI
								</button>
							</div>
						</div>
					</div>
				</nav>

				<div className="user-info">
					<button onClick={handleLogout} className="logout-button">
						Logout
					</button>
				</div>
			</header>

			<div className="mobile-nav" aria-label="Mobile navigation">
				<button type="button" className="mobile-nav-button" onClick={() => onNavigate("dashboard")}>
					Home
				</button>
				<ImageToPromptMenu activeView={activeView} onNavigate={onNavigate} mobile />
				<button type="button" className={activeView === "ai-chat" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("ai-chat")}>
					AI-Chat
				</button>
				<button type="button" className={activeView === "history" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("history")}>
					History
				</button>
				<button type="button" className={activeView === "files" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("files")}>
					Files
				</button>
				<button type="button" className={activeView === "clipboard" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("clipboard")}>
					Clipboard
				</button>
				<button type="button" className={activeView === "pose-prompt" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("pose-prompt")}>
					Pose-Prompt
				</button>
				<button type="button" className={activeView === "instruction" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("instruction")}>
					Instruction Management
				</button>
				<button type="button" className={activeView === "prompt-editor" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("prompt-editor")}>
					Prompt Editor
				</button>
				<button type="button" className={activeView === "ai-prompt-editor" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("ai-prompt-editor")}>
					AI-Prompt Editor
				</button>
				<button type="button" className={activeView === "ocr-ai" ? "mobile-nav-button mobile-nav-button--active" : "mobile-nav-button"} onClick={() => onNavigate("ocr-ai")}>
					OCR AI
				</button>
			</div>

			<div className="dashboard-content">
				{activeView === "dashboard" ? (
					<>
						<div className="dashboard-card">
							<h2>Dashboard Content</h2>
							<p>You are now logged in and can access the dashboard.</p>
						</div>
						<div className="dashboard-card">
							<h2>Features</h2>
							<ul>
								<li>Secure authentication</li>
								<li>Session management</li>
								<li>Easy logout</li>
							</ul>
						</div>
					</>
				) : activeView === "image-prompt" ? (
					<div className="dashboard-card dashboard-card--full">
						<ImagePrompt embedded onBackToDashboard={() => onNavigate("dashboard")} />
					</div>
				) : activeView === "image-cloud" ? (
					<div className="dashboard-card dashboard-card--full">
						<ImageCloud embedded onBackToDashboard={() => onNavigate("dashboard")} />
					</div>
				) : activeView === "ai-chat" ? (
					<div className="dashboard-card dashboard-card--full">
						<AIChat embedded onBackToDashboard={() => onNavigate("dashboard")} />
					</div>
			) : activeView === "history" ? (
				<div className="dashboard-card dashboard-card--full">
					<ImagePromptHistory onBackToDashboard={() => onNavigate("dashboard")} embedded />
				</div>
			) : activeView === "instruction" ? (
				<div className="dashboard-card dashboard-card--full">
					<InstructionManagement />
				</div>
			) : activeView === "clipboard" ? (
				<div className="dashboard-card dashboard-card--full">
				<Clipboard embedded cache={clipboardCache} />
				</div>
			) : activeView === "pose-prompt" ? (
				<div className="dashboard-card dashboard-card--full">
					<PosePrompt embedded cache={posePromptCache} />
				</div>
			) : activeView === "files" ? (
				<div className="dashboard-card dashboard-card--full">
					<Files embedded cache={filesCache} />
				</div>
			) : activeView === "prompt-editor" ? (
				<div className="dashboard-card dashboard-card--full">
					<PromptEditor embedded />
				</div>
			) : activeView === "ai-prompt-editor" ? (
				<div className="dashboard-card dashboard-card--full">
					<AIPromptEditor embedded />
				</div>
			) : activeView === "ocr-ai" ? (
				<div className="dashboard-card dashboard-card--full">
					<OCRAI embedded />
				</div>
			) : null}
			</div>
		</div>
	);
}
