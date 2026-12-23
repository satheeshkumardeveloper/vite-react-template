export type EntryCache<T> = {
	entries: T[] | null;
	localEntries: T[] | null;
	localLoad: Promise<T[]> | null;
	listeners: Set<(entries: T[]) => void>;
	version: number;
};

export function invalidateEntryCache<T>(cache: EntryCache<T>) {
	cache.entries = null;
	cache.version += 1;
}

export function publishEntryCache<T>(cache: EntryCache<T>, entries: T[]) {
	cache.entries = entries;
	cache.listeners.forEach((listener) => listener(entries));
}

export async function getLocalEntries<T>(cache: EntryCache<T>, load: () => Promise<T[]>): Promise<T[]> {
	if (cache.localEntries !== null) return cache.localEntries;
	if (cache.localLoad === null) {
		cache.localLoad = load()
			.then((entries) => {
				cache.localEntries = entries;
				return entries;
			})
			.finally(() => {
				cache.localLoad = null;
			});
	}
	return cache.localLoad;
}
