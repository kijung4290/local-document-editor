import { useSyncExternalStore } from "react";
// 주소 표시줄 대신 해시로 화면을 바꿉니다.
const subscribe = (notify: () => void) => { window.addEventListener("hashchange", notify); return () => window.removeEventListener("hashchange", notify); };
export const usePath = () => useSyncExternalStore(subscribe, () => location.hash.slice(1) || "/projects");
const go = (path: string) => { location.hash = path; };
const router = { push: go, replace: (path: string) => { location.replace(`#${path}`); }, back: () => history.back(), refresh() {}, prefetch() {} };
export const useRouter = () => router;
export const usePathname = usePath;
export const useParams = () => ({ project_id: usePath().split("/")[2] ?? "" });
export const useSearchParams = () => new URLSearchParams();
