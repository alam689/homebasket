// The shared code reads Vite's import.meta.env in the browser. On the server it is undefined:
// only code paths that never run here (photoUrl) touch it.
interface ImportMeta {
  readonly env: { BASE_URL: string; [key: string]: string | undefined }
}
