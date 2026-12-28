/* eslint-disable react-refresh/only-export-components -- shared context and hook */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CircleCheck, CircleAlert, X } from "lucide-react";

const NoticeContext = createContext(() => {});
export const useNotice = () => useContext(NoticeContext);

export default function NoticeProvider({ children }) {
  const [notice, setNotice] = useState(null);
  const timer = useRef(null);
  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setNotice(null);
  }, []);
  const notify = useCallback((message, tone = "error") => {
    clearTimeout(timer.current);
    setNotice({ message, tone });
    timer.current = setTimeout(() => setNotice(null), 7000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const Icon = notice?.tone === "success" ? CircleCheck : CircleAlert;
  return (
    <NoticeContext.Provider value={notify}>
      {children}
      {notice && <div role={notice.tone === "error" ? "alert" : "status"} className="app-notice">
        <Icon size={18} className={notice.tone === "success" ? "text-emerald-600 shrink-0" : "text-red-500 shrink-0"} />
        <p>{notice.message}</p>
        <button onClick={dismiss} aria-label="Dismiss notification"><X size={16} /></button>
      </div>}
    </NoticeContext.Provider>
  );
}
