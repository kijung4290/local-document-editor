/** 읽은 그림을 두었다가 다시 씁니다. 오래 쓰지 않은 것부터 버리고, 읽지 못한 것은 다음에 다시 읽습니다. */
export function createSourceCache<T>(limit: number): (key: string, load: () => Promise<T>) => Promise<T> {
	const cache = new Map<string, Promise<T>>();
	return (key, load) => {
		let source = cache.get(key);
		if (source) {
			cache.delete(key);
		} else {
			source = load();
			source.catch(() => cache.delete(key));
		}
		cache.set(key, source);
		if (cache.size > limit) cache.delete(cache.keys().next().value as string);
		return source;
	};
}
