
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Mail, Menu, Phone, X } from "lucide-react";
import logo from "@/assets/rodrinox-oficial.png";
import { company, nav } from "@/content/site";
import { btn } from "./primitives";
import { cn } from "@/lib/utils";
import { usePublicSite } from "@/lib/site-cms";

export function Header() {
  const cms = usePublicSite();
  const identity = cms.content("site.identidade", {});
  const contact = cms.content("contato.dados", {});
  const tagline = String(identity.tagline ?? company.tagline);
  const logoUrl = String(identity.logo_url ?? "");
  const email = String(contact.email ?? company.email);
  const phone = String(contact.telefone ?? company.phone);
  const phoneHref = String(contact.telefone_link ?? company.phoneHref);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onOutside);
    };
  }, [open]);

  return (
    <header ref={headerRef} className="fixed inset-x-0 top-0 z-50">
      <div
        className={cn(
          "site-header-contact bg-navy-deep text-navy-foreground/80 transition-all duration-300",
          scrolled ? "h-0 overflow-hidden" : "h-9"
        )}
      >
        <div className="container-site flex h-9 items-center justify-between text-xs">
          <span className="hidden sm:block">{tagline}</span>
          <div className="flex items-center gap-5">
            <a
              href={`mailto:${email}`}
              className="flex items-center gap-1.5 hover:text-accent"
            >
              <Mail className="h-3.5 w-3.5" />
              {email}
            </a>
            <a
              href={phoneHref}
              className="hidden items-center gap-1.5 hover:text-accent md:flex"
            >
              <Phone className="h-3.5 w-3.5" />
              {phone}
            </a>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "site-header-strip border-b bg-white transition-shadow",
          scrolled && "shadow-card"
        )}
      >
        <div className="site-header-inner container-site flex h-20 items-center gap-6">
          <Link to="/" aria-label="Rodrinox Pro — início" onClick={() => setOpen(false)} className="site-header-brand shrink-0">
            <img
              src={logoUrl || logo}
              alt="Rodrinox Pro"
              className="h-14 w-auto"
              width={1920}
              height={640}
            />
          </Link>

          <button
            ref={toggleRef}
            type="button"
            className="site-header-toggle text-primary"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            aria-expanded={open}
            aria-controls="site-mobile-navigation"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X className="h-7 w-7" /> : <Menu className="h-7 w-7" />}
          </button>
        </div>

        {/* MENU MOBILE */}
        {open && (
          <nav
            id="site-mobile-navigation"
            className="site-header-mobile-nav border-t bg-card"
            aria-label="Menu principal"
          >
            <div className="container-site flex flex-col py-4">
              {nav.map((n) =>
                "external" in n && n.external ? (
                  <a
                    key={n.to}
                    href={n.to}
                    onClick={() => setOpen(false)}
                    className="border-b py-3 font-medium text-primary last:border-0"
                  >
                    {n.label}
                  </a>
                ) : (
                  <Link
                    key={n.to}
                    to={n.to}
                    onClick={() => setOpen(false)}
                    className="border-b py-3 font-medium text-primary last:border-0"
                  >
                    {n.label}
                  </Link>
                )
              )}

              <Link
                to="/orcamento"
                onClick={() => setOpen(false)}
                className={cn("site-header-mobile-cta", btn.base, btn.accent, "mt-4")}
              >
                Solicitar orçamento
              </Link>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
