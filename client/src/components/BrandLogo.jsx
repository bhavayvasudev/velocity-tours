export default function BrandLogo({ className = "", decorative = false, sizes = '(max-width: 767px) 35px, 40px' }) {
  return <img src="/logo-40.webp" srcSet="/logo-40.webp 40w, /logo-52.webp 52w, /logo-80.webp 80w, /logo-104.webp 104w, /logo.webp 159w" sizes={sizes} width="159" height="155" alt={decorative ? "" : "Velocity Tours"} className={`brand-logo ${className}`} />;
}
