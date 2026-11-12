import { createContext, useContext } from "react";
import type { AccessStatus } from "../shared/auth";

export const AuthContext = createContext<{
  status: AccessStatus;
  signOut: () => Promise<void>;
} | null>(null);
export const useAuth = () => useContext(AuthContext);
