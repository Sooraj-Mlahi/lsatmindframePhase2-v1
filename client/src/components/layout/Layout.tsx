import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Footer } from "@/components/layout/Footer";
import { Menu } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

export default function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const isLanding = location.pathname === "/";
  const [isOpen, setIsOpen] = useState(false);
  
  // These routes require a custom navbar (End Session), so we hide the main layout nav/footer
  const isSession = location.pathname.includes("/practice/session") || location.pathname.includes("/practice/rc-session");

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const getUserInitials = () => {
    // Try to get initials from user metadata (displayName) first
    const displayName = user?.user_metadata?.display_name || user?.user_metadata?.displayName;
    if (displayName && typeof displayName === 'string') {
      const nameParts = displayName.trim().split(/\s+/);
      if (nameParts.length >= 2) {
        return (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
      }
      return displayName.slice(0, 2).toUpperCase();
    }
    // Fallback to email
    if (user?.email) {
      return user.email.slice(0, 2).toUpperCase();
    }
    return "U";
  };

  if (isLanding || isSession) {
    return <Outlet />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-background font-sans text-text-main selection:bg-accent-blue/20 selection:text-accent-blue">
      <nav className="fixed top-0 w-full z-50 bg-background/90 backdrop-blur-md border-b border-border-subtle h-20">
        <div className="max-w-7xl mx-auto px-6 lg:px-12 h-full">
          <div className="flex justify-between items-center h-full">
            <Link to="/dashboard" className="flex items-center gap-4 group">
              <div className="w-6 h-6 bg-gradient-to-br from-accent-blue/80 to-accent-indigo/80 rounded flex items-center justify-center shadow-glow group-hover:scale-105 transition-transform">
                <span className="text-white font-mono font-bold text-[10px]">M</span>
              </div>
              <span className="font-mono text-[10px] tracking-[0.2em] text-text-secondary uppercase group-hover:text-white transition-colors">
                LSAT Mindframe
              </span>
            </Link>

            {/* Desktop Nav */}
            <div className="hidden md:flex items-center gap-10">
              <NavItem to="/dashboard">Dashboard</NavItem>
              <NavItem to="/practice">Diagnostics</NavItem>
              <NavItem to="/review">Tracker</NavItem>
              <NavItem to="/insights">Insights</NavItem>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden md:block">
                  <DropdownMenu>
                    <DropdownMenuTrigger className="outline-none">
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border-subtle bg-surface-highlight border-text-faint cursor-pointer group shadow-glow hover:border-accent-blue/50 transition-colors">
                        <div className="w-2 h-2 rounded-full bg-accent-blue"></div>
                        <span className="font-mono text-[10px] text-white">{getUserInitials()}</span>
                      </div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48 bg-surface border border-border-subtle">
                      <DropdownMenuItem asChild>
                        <Link to="/profile" className="cursor-pointer text-[12px] font-mono text-text-secondary hover:text-white focus:text-white focus:bg-surface-highlight">
                          Profile
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem 
                        onClick={handleSignOut}
                        className="cursor-pointer text-[12px] font-mono text-accent-red hover:text-accent-red focus:text-accent-red focus:bg-accent-red/10"
                      >
                        Log Out
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
              </div>

              {/* Mobile Nav Trigger */}
              <div className="md:hidden">
                <Sheet open={isOpen} onOpenChange={setIsOpen}>
                  <SheetTrigger asChild>
                    <button className="text-text-secondary hover:text-white">
                      <Menu className="w-6 h-6" />
                    </button>
                  </SheetTrigger>
                  <SheetContent side="right" className="bg-background border-l border-border-subtle w-64 p-0">
                    <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                    <SheetDescription className="sr-only">Main navigation menu for mobile devices</SheetDescription>
                    <div className="flex flex-col gap-6 p-6 mt-10">
                      <MobileNavItem to="/dashboard" onClick={() => setIsOpen(false)}>Dashboard</MobileNavItem>
                      <MobileNavItem to="/practice" onClick={() => setIsOpen(false)}>Diagnostics</MobileNavItem>
                      <MobileNavItem to="/review" onClick={() => setIsOpen(false)}>Tracker</MobileNavItem>
                      <MobileNavItem to="/insights" onClick={() => setIsOpen(false)}>Insights</MobileNavItem>
                      <div className="h-px bg-border-subtle my-2" />
                      <MobileNavItem to="/profile" onClick={() => setIsOpen(false)}>Profile</MobileNavItem>
                      <button 
                        onClick={() => { setIsOpen(false); handleSignOut(); }} 
                        className="text-lg font-mono font-normal text-accent-red hover:text-white transition-colors text-left"
                      >
                        Log Out
                      </button>
                    </div>
                  </SheetContent>
                </Sheet>
              </div>
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-grow pt-28 px-6 lg:px-12 max-w-7xl mx-auto w-full flex flex-col relative">
        <Outlet />
      </main>
      
      <Footer />
    </div>
  );
}

function NavItem({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={to === "/dashboard"}
      className={({ isActive }) =>
        cn(
          "text-[13px] transition-colors",
          isActive
            ? "font-medium text-white relative after:absolute after:-bottom-8 after:left-0 after:w-full after:h-[1px] after:bg-accent-blue after:content-['']"
            : "font-normal text-text-secondary hover:text-white"
        )
      }
    >
      {children}
    </NavLink>
  );
}

function MobileNavItem({ to, children, onClick, className }: { to: string; children: React.ReactNode; onClick: () => void; className?: string }) {
    return (
      <NavLink
        to={to}
        onClick={onClick}
        end={to === "/dashboard"}
        className={({ isActive }) =>
          cn(
            "text-lg font-mono transition-colors",
            isActive
              ? "font-bold text-accent-blue"
              : "font-normal text-text-secondary hover:text-white",
            className
          )
        }
      >
        {children}
      </NavLink>
    );
  }
