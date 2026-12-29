export default function BrandLogo({ className = "", decorative = false }) {
  return <img src="/logo.webp" width="159" height="155" alt={decorative ? "" : "Velocity Tours"} className={`brand-logo ${className}`} />;
}
