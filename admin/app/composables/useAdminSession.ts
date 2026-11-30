import type {AdminIdentity} from "../../shared/contracts"

/** Signed-in admin shared by the middleware, layout and API plugin; undefined until the session was checked. */
export const useAdminSession = () => useState<AdminIdentity | null | undefined>("admin-session", () => undefined)
