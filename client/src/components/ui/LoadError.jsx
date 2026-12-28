import { ArrowLeft, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Button from "./Button";
import EmptyState from "./EmptyState";

export default function LoadError({ backTo, title = "This record could not be loaded" }) {
  const navigate = useNavigate();
  return (
    <div className="app-page">
      <div><Button variant="ghost" icon={ArrowLeft} onPress={() => navigate(backTo)}>Back to records</Button></div>
      <div className="workspace-panel">
        <EmptyState title={title} description="Check your connection or return to the list and try again." ignoreSessionError
          action={<Button variant="outline" icon={RefreshCw} onPress={() => window.location.reload()}>Try again</Button>} />
      </div>
    </div>
  );
}
