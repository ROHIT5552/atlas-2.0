import { createContext, useContext } from "react";

export const NotificationContext = createContext(() => {});
export const useToast = () => useContext(NotificationContext);
