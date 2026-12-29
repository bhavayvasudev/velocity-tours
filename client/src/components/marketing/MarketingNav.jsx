import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import BrandLogo from "../BrandLogo";

export default function MarketingNav() {
  return (
    <header className="app-header">
      <nav className="app-header-inner" aria-label="Workspace entry">
        <Link to="/" className="app-brand" aria-label="Velocity Tours home">
          <BrandLogo decorative />
          <span className="app-brand-name">Velocity<span>Tours</span></span>
        </Link>
        <Link to="/app" className="workspace-entry-link">Open Dashboard<ArrowUpRight size={15} /></Link>
      </nav>
    </header>
  );
}
