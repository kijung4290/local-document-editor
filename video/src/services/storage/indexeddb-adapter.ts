import type { StorageAdapter } from "./types";

// 저장할 때마다 새로 열면 닫히지 않은 연결이 쌓이므로, 데이터베이스마다 하나를 함께 씁니다.
const connections = new Map<string, Promise<IDBDatabase>>();

export class IndexedDBAdapter<T> implements StorageAdapter<T> {
	private dbName: string;
	private storeName: string;
	private version: number;

	constructor({
		dbName,
		storeName,
		version = 1,
	}: {
		dbName: string;
		storeName: string;
		version?: number;
	}) {
		this.dbName = dbName;
		this.storeName = storeName;
		this.version = version;
	}

	private getDB(): Promise<IDBDatabase> {
		const existing = connections.get(this.dbName);
		if (existing) return existing;

		const forget = () => connections.delete(this.dbName);
		const opening = new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(this.dbName, this.version);

			request.onerror = () => {
				forget();
				reject(request.error);
			};
			request.onsuccess = () => {
				const db = request.result;
				db.onclose = forget;
				// 데이터베이스를 지우려면 열린 연결이 비켜 줘야 합니다.
				db.onversionchange = () => {
					forget();
					db.close();
				};
				resolve(db);
			};

			request.onupgradeneeded = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;
				if (!db.objectStoreNames.contains(this.storeName)) {
					db.createObjectStore(this.storeName, { keyPath: "id" });
				}
			};
		});
		connections.set(this.dbName, opening);
		return opening;
	}

	private async read<R>(
		run: (store: IDBObjectStore) => IDBRequest<R>,
	): Promise<R> {
		const db = await this.getDB();
		return new Promise((resolve, reject) => {
			const request = run(
				db.transaction(this.storeName, "readonly").objectStore(this.storeName),
			);
			request.onerror = () => reject(request.error);
			request.onsuccess = () => resolve(request.result);
		});
	}

	private async write(run: (store: IDBObjectStore) => void): Promise<void> {
		const db = await this.getDB();
		return new Promise((resolve, reject) => {
			const transaction = db.transaction(this.storeName, "readwrite");
			// 디스크가 모자라면 요청은 성공하고 마지막 커밋에서 취소됩니다. 커밋까지 끝나야 저장된 것입니다.
			transaction.oncomplete = () => resolve();
			transaction.onabort = () =>
				reject(transaction.error ?? new Error("저장이 취소되었습니다"));
			run(transaction.objectStore(this.storeName));
		});
	}

	async get(key: string): Promise<T | null> {
		return (await this.read<T | undefined>((store) => store.get(key))) ?? null;
	}

	set({ key, value }: { key: string; value: T }): Promise<void> {
		return this.write((store) => store.put({ id: key, ...value }));
	}

	remove(key: string): Promise<void> {
		return this.write((store) => store.delete(key));
	}

	list(): Promise<string[]> {
		return this.read((store) => store.getAllKeys()) as Promise<string[]>;
	}

	getAll(): Promise<T[]> {
		return this.read((store) => store.getAll());
	}

	clear(): Promise<void> {
		return this.write((store) => store.clear());
	}
}

export async function deleteDatabase({
	dbName,
}: {
	dbName: string;
}): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.deleteDatabase(dbName);
		request.onsuccess = () => resolve();
		request.onerror = () => reject(request.error);
	});
}
