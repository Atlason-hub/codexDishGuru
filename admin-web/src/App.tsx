import React from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate
} from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import {
  createCompany,
  deleteCompany,
  fetchCompanies,
  searchCities,
  searchStreets,
  updateCompany,
  uploadCompanyLogo
} from "./companiesApi";
import type { CityOption, Company, StreetOption } from "./companiesTypes";
import { fetchCompanyUsers } from "./companyUsersApi";
import type { CompanyUserItem } from "./companyUsersApi";
import { createUser, deleteUser, fetchUsers, updateUser } from "./usersApi";
import type { AdminUser } from "./usersApi";
import { createContent, deleteContent, fetchContent, updateContent } from "./contentApi";
import type { ContentItem } from "./contentApi";
import { deleteDishReport, fetchDishReports } from "./dishReportsApi";
import type { DishReportItem } from "./dishReportsApi";
import GroupsPage from "./GroupsPage";
import ErrorMonitoringPage from "./ErrorMonitoringPage";
import {
  fetchMemberCounts,
  reviewMembers,
  type MemberCounts,
  type MemberSection
} from "./memberNotifications";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="panel">Loading...</div>;
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  return <>{children}</>;
}

function LoginPage() {
  const { login, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
      const redirectTo =
        (location.state as { from?: { pathname?: string } } | null)?.from
          ?.pathname || "/";
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    if (user) {
      const redirectTo =
        (location.state as { from?: { pathname?: string } } | null)?.from
          ?.pathname || "/";
      navigate(redirectTo, { replace: true });
    }
  }, [location.state, navigate, user]);

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="logo">DishGuru Admin</div>
        <h1>Sign in</h1>
        <p className="muted">Access the control room.</p>
        <form onSubmit={handleSubmit} className="form">
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@dishguru.com"
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
          {error && <div className="error">{error}</div>}
          <button type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
      <div className="login-ambient" aria-hidden="true" />
    </div>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  const { changePassword, logout, user } = useAuth();
  const location = useLocation();
  const [memberCounts, setMemberCounts] = React.useState<MemberCounts>({ companies: 0, groups: 0 });
  const reviewedPath = React.useRef<string | null>(null);
  const countsRequest = React.useRef(0);
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = React.useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = React.useState(false);

  React.useEffect(() => {
    countsRequest.current += 1;
    reviewedPath.current = null;
    setMemberCounts({ companies: 0, groups: 0 });
    if (!user?.id) return;
    let active = true;
    const refresh = async () => {
      const requestId = ++countsRequest.current;
      try {
        const counts = await fetchMemberCounts();
        if (active && requestId === countsRequest.current) setMemberCounts(counts);
      } catch {
        // Preserve the last visible counts on transient network errors.
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [user?.id]);

  const markReviewed = React.useCallback(async (section: MemberSection) => {
    const requestId = ++countsRequest.current;
    try {
      const counts = await reviewMembers(section);
      if (requestId === countsRequest.current) setMemberCounts(counts);
    } catch {
      // A later poll retries; never silently hide a badge after a failed review.
    }
  }, []);

  React.useEffect(() => {
    if (!user?.id || reviewedPath.current === location.pathname) return;
    reviewedPath.current = location.pathname;
    if (location.pathname === "/companies") void markReviewed("companies");
    if (location.pathname === "/groups") void markReviewed("groups");
  }, [location.pathname, markReviewed, user?.id]);

  const companiesNewCount = memberCounts.companies;
  const groupsNewCount = memberCounts.groups;

  const closePasswordModal = () => {
    if (passwordSaving) return;
    setPasswordModalOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  const submitPasswordChange = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }

    try {
      setPasswordSaving(true);
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordSuccess("Password updated successfully.");
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "Password update failed.");
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="app-shell">
      <main className="main">
        <header className="topbar">
          <div className="topbar-brand">
            <div className="brand-mark">
              <img src="/favicon.png" alt="DishGuru logo" />
            </div>
            <div>
              <div className="topbar-title">DishGuru Admin</div>
              <div className="muted">Company management console.</div>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="topbar-chip">Live</div>
            <button
              type="button"
              className="ghost topbar-password"
              onClick={() => setPasswordModalOpen(true)}
            >
              Change password
            </button>
            <button type="button" className="ghost topbar-logout" onClick={logout}>
              Logout
            </button>
          </div>
        </header>
        <nav className="topnav">
          <NavLink to="/companies" onClick={() => void markReviewed("companies")}>
            Companies
            {companiesNewCount > 0 && <span className="topnav-badge" aria-label={`${companiesNewCount} new company members`}>{companiesNewCount}</span>}
          </NavLink>
          <NavLink to="/groups" onClick={() => void markReviewed("groups")}>
            Groups
            {groupsNewCount > 0 && <span className="topnav-badge" aria-label={`${groupsNewCount} new group members`}>{groupsNewCount}</span>}
          </NavLink>
          <NavLink to="/reports">Dish Reports</NavLink>
          <NavLink to="/errors">App Errors</NavLink>
        </nav>
        <div className="content">{children}</div>
      </main>
      {passwordModalOpen && (
        <div className="modal-overlay" onClick={closePasswordModal}>
          <form
            className="confirm-modal password-modal"
            onSubmit={submitPasswordChange}
            onClick={(event) => event.stopPropagation()}
          >
            <h3>Change password</h3>
            <p className="muted">Use at least 8 characters for the new password.</p>
            <label className="field">
              <span>Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>New password</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Confirm new password</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmNewPassword}
                onChange={(event) => setConfirmNewPassword(event.target.value)}
                required
              />
            </label>
            {passwordError && <div className="error">{passwordError}</div>}
            {passwordSuccess && <div className="success">{passwordSuccess}</div>}
            <div className="form-actions confirm-modal-actions">
              <button type="submit" disabled={passwordSaving}>
                {passwordSaving ? "Updating..." : "Update password"}
              </button>
              <button type="button" className="ghost" onClick={closePasswordModal}>
                Close
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Card({ title, value, meta }: { title: string; value: string; meta: string }) {
  return (
    <div className="card">
      <div className="card-title">{title}</div>
      <div className="card-value">{value}</div>
      <div className="card-meta">{meta}</div>
    </div>
  );
}

function DashboardPage() {
  return (
    <div className="grid">
      <Card title="Active Sessions" value="142" meta="+12% vs last week" />
      <Card title="Reported Items" value="9" meta="2 pending review" />
      <Card title="New Signups" value="48" meta="Peak at 4pm" />
      <Card title="Support Queue" value="5" meta="All within SLA" />
      <section className="panel">
        <h2>Activity Pulse</h2>
        <p className="muted">
          Real-time moderation and user events will render here once the backend is
          wired.
        </p>
        <div className="pulse">
          <div />
          <div />
          <div />
          <div />
        </div>
      </section>
      <section className="panel">
        <h2>Quick Actions</h2>
        <div className="actions">
          <button>Review reports</button>
          <button className="ghost">Manage roles</button>
          <button className="ghost">Export logs</button>
        </div>
      </section>
    </div>
  );
}

function UsersPage() {
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<"admin" | "viewer">("viewer");
  const [status, setStatus] = React.useState<"active" | "disabled">("active");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const load = async () => {
      try {
        const data = await fetchUsers();
        setUsers(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load users.");
      }
    };
    void load();
  }, []);

  const resetForm = () => {
    setFullName("");
    setEmail("");
    setRole("viewer");
    setStatus("active");
    setEditingId(null);
    setShowForm(false);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!fullName.trim() || !email.trim()) {
      return;
    }
    try {
      if (editingId) {
        const next = await updateUser(editingId, {
          full_name: fullName.trim(),
          email: email.trim(),
          role,
          status
        });
        setUsers(next);
      } else {
        const newUser = {
          id: crypto.randomUUID(),
          full_name: fullName.trim(),
          email: email.trim(),
          role,
          status
        };
        const next = await createUser(newUser);
        setUsers(next);
      }
      setError(null);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save user.");
    }
  };

  const handleEdit = (user: AdminUser) => {
    setEditingId(user.id);
    setFullName(user.full_name);
    setEmail(user.email);
    setRole(user.role);
    setStatus(user.status);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      const next = await deleteUser(id);
      setUsers(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user.");
    }
  };

  return (
    <section className="panel">
      <h2>Users</h2>
      <p className="muted">Create and manage admin users.</p>
      {error && <div className="error">{error}</div>}
      {!showForm && (
        <button type="button" onClick={() => setShowForm(true)}>
          New User
        </button>
      )}
      {showForm && (
        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Full name</span>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Avery James"
              required
            />
          </label>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="avery@dishguru.com"
              required
            />
          </label>
          <label className="field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as any)}>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer</option>
            </select>
          </label>
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="submit">{editingId ? "Update User" : "Add User"}</button>
            <button type="button" className="ghost" onClick={resetForm}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="table">
        <div className="row header">
          <span>Name</span>
          <span>Email</span>
          <span>Role</span>
          <span>Status</span>
          <span>Actions</span>
        </div>
        {users.length === 0 && (
          <div className="row">
            <span>No users yet.</span>
            <span />
            <span />
            <span />
            <span />
          </div>
        )}
        {users.map((user) => (
          <div className="row" key={user.id}>
            <span>{user.full_name}</span>
            <span>{user.email}</span>
            <span>{user.role}</span>
            <span>{user.status}</span>
            <span className="row-actions">
              <button type="button" className="ghost" onClick={() => handleEdit(user)}>
                Edit
              </button>
              <button type="button" className="ghost" onClick={() => handleDelete(user.id)}>
                Delete
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ContentPage() {
  const [items, setItems] = React.useState<ContentItem[]>([]);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [type, setType] = React.useState<ContentItem["type"]>("post");
  const [status, setStatus] = React.useState<ContentItem["status"]>("draft");
  const [author, setAuthor] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const load = async () => {
      try {
        const data = await fetchContent();
        setItems(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load content.");
      }
    };
    void load();
  }, []);

  const resetForm = () => {
    setTitle("");
    setType("post");
    setStatus("draft");
    setAuthor("");
    setEditingId(null);
    setShowForm(false);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !author.trim()) {
      return;
    }
    try {
      if (editingId) {
        const next = await updateContent(editingId, {
          title: title.trim(),
          type,
          status,
          author: author.trim()
        });
        setItems(next);
      } else {
        const newItem: ContentItem = {
          id: crypto.randomUUID(),
          title: title.trim(),
          type,
          status,
          author: author.trim()
        };
        const next = await createContent(newItem);
        setItems(next);
      }
      setError(null);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save content.");
    }
  };

  const handleEdit = (item: ContentItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setType(item.type);
    setStatus(item.status);
    setAuthor(item.author);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      const next = await deleteContent(id);
      setItems(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete content.");
    }
  };

  return (
    <section className="panel">
      <h2>Content</h2>
      <p className="muted">Manage curated content across the platform.</p>
      {error && <div className="error">{error}</div>}
      {!showForm && (
        <button type="button" onClick={() => setShowForm(true)}>
          New Content
        </button>
      )}
      {showForm && (
        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Summer Menu Highlights"
              required
            />
          </label>
          <label className="field">
            <span>Author</span>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Chef Lina"
              required
            />
          </label>
          <label className="field">
            <span>Type</span>
            <select value={type} onChange={(e) => setType(e.target.value as any)}>
              <option value="post">Post</option>
              <option value="review">Review</option>
              <option value="recipe">Recipe</option>
            </select>
          </label>
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="submit">{editingId ? "Update Content" : "Add Content"}</button>
            <button type="button" className="ghost" onClick={resetForm}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="table">
        <div className="row header">
          <span>Title</span>
          <span>Type</span>
          <span>Status</span>
          <span>Author</span>
          <span>Actions</span>
        </div>
        {items.length === 0 && (
          <div className="row">
            <span>No content yet.</span>
            <span />
            <span />
            <span />
            <span />
          </div>
        )}
        {items.map((item) => (
          <div className="row" key={item.id}>
            <span>{item.title}</span>
            <span>{item.type}</span>
            <span>{item.status}</span>
            <span>{item.author}</span>
            <span className="row-actions">
              <button type="button" className="ghost" onClick={() => handleEdit(item)}>
                Edit
              </button>
              <button type="button" className="ghost" onClick={() => handleDelete(item.id)}>
                Delete
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function CompaniesPage() {
  const { user, confirmPassword } = useAuth();
  const MAX_LOGO_BYTES = 200 * 1024;
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [showForm, setShowForm] = React.useState(false);
  const [name, setName] = React.useState("");
  const [domain, setDomain] = React.useState("");
  const [street, setStreet] = React.useState("");
  const [streetId, setStreetId] = React.useState<number | null>(null);
  const [number, setNumber] = React.useState("");
  const generateCompanyKey = () =>
    Math.random().toString(36).slice(2, 8).toUpperCase();
  const [companyKey, setCompanyKey] = React.useState<string>(generateCompanyKey());
  const [orderVendor, setOrderVendor] = React.useState<Company["orderVendor"]>("10bis");
  const [cityQuery, setCityQuery] = React.useState("");
  const [cityId, setCityId] = React.useState<number | null>(null);
  const [logoUrl, setLogoUrl] = React.useState<string | undefined>(undefined);
  const [logoFile, setLogoFile] = React.useState<File | null>(null);
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const [apiError, setApiError] = React.useState<string | null>(null);
  const [cityOptions, setCityOptions] = React.useState<CityOption[]>([]);
  const [cityLoading, setCityLoading] = React.useState(false);
  const [cityApiError, setCityApiError] = React.useState<string | null>(null);
  const [streetOptions, setStreetOptions] = React.useState<StreetOption[]>([]);
  const [streetLoading, setStreetLoading] = React.useState(false);
  const [streetApiError, setStreetApiError] = React.useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = React.useState(false);
  const [isCityOpen, setIsCityOpen] = React.useState(false);
  const [isStreetOpen, setIsStreetOpen] = React.useState(false);
  const cityRef = React.useRef<HTMLDivElement | null>(null);
  const streetRef = React.useRef<HTMLDivElement | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [pendingDeleteId, setPendingDeleteId] = React.useState<string | null>(null);
  const [deletePassword, setDeletePassword] = React.useState("");
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = React.useState(false);
  const [usersModalCompany, setUsersModalCompany] = React.useState<Company | null>(null);
  const [companyUsers, setCompanyUsers] = React.useState<CompanyUserItem[]>([]);
  const [isLoadingCompanyUsers, setIsLoadingCompanyUsers] = React.useState(false);
  const [companyUsersError, setCompanyUsersError] = React.useState<string | null>(null);


  const withTimeout = async <T,>(promise: Promise<T>, label: string, ms = 12000) => {
    let timeoutId: number | undefined;
    const timeout = new Promise<T>((_resolve, reject) => {
      timeoutId = window.setTimeout(() => {
        reject(new Error(`${label} timed out. Check Supabase settings/RLS.`));
      }, ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    }
  };

  React.useEffect(() => {
    const load = async () => {
      try {
        const data = await fetchCompanies();
        setCompanies(data);
        setApiError(null);
      } catch (err) {
        setApiError(err instanceof Error ? err.message : "Failed to load companies.");
      }
    };

    void load();
  }, []);


  const resetForm = () => {
    setName("");
    setDomain("");
    setOrderVendor("10bis");
    setStreet("");
    setStreetId(null);
    setNumber("");
    setCompanyKey(generateCompanyKey());
    setCityQuery("");
    setCityId(null);
    setLogoUrl(undefined);
    setLogoFile(null);
    setLogoError(null);
    setEditingId(null);
    setShowForm(false);
    setSubmitAttempted(false);
    setIsCityOpen(false);
    setIsStreetOpen(false);
    setStreetOptions([]);
    setFormError(null);
  };

  const closeDeleteModal = () => {
    setPendingDeleteId(null);
    setDeletePassword("");
    setDeleteError(null);
    setIsConfirmingDelete(false);
  };

  const closeUsersModal = () => {
    setUsersModalCompany(null);
    setCompanyUsers([]);
    setCompanyUsersError(null);
    setIsLoadingCompanyUsers(false);
  };

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (cityRef.current && !cityRef.current.contains(event.target as Node)) {
        setIsCityOpen(false);
      }
      if (streetRef.current && !streetRef.current.contains(event.target as Node)) {
        setIsStreetOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const formatCreatedDate = (value?: string) => {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  };

  React.useEffect(() => {
    if (!showForm) {
      setIsCityOpen(false);
      return;
    }
    if (!cityQuery.trim()) {
      setCityOptions([]);
      setIsCityOpen(false);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      setCityLoading(true);
      setCityApiError(null);
      try {
        const results = await searchCities(cityQuery.trim());
        setCityOptions(results);
      } catch (err) {
        setCityApiError(err instanceof Error ? err.message : "City search failed.");
      } finally {
        setCityLoading(false);
      }
    }, 300);

    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [cityQuery, showForm]);

  React.useEffect(() => {
    if (!showForm) {
      setIsStreetOpen(false);
      return;
    }
    if (!cityId || !street.trim()) {
      setStreetOptions([]);
      setIsStreetOpen(false);
      return;
    }

    const timeout = setTimeout(async () => {
      setStreetLoading(true);
      setStreetApiError(null);
      try {
        const results = await searchStreets(street.trim(), cityId);
        setStreetOptions(results);
      } catch (err) {
        setStreetApiError(err instanceof Error ? err.message : "Street search failed.");
      } finally {
        setStreetLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timeout);
    };
  }, [cityId, showForm, street]);

  const handleLogoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      setLogoUrl(undefined);
      setLogoFile(null);
      setLogoError(null);
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoUrl(undefined);
      setLogoFile(null);
      setLogoError("Logo must be under 200 KB.");
      return;
    }
    setLogoError(null);
    setLogoFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitAttempted(true);
    setFormError(null);
    if (!name.trim() || !domain.trim() || !street.trim() || !number.trim()) {
      setFormError("Please fill all required fields.");
      return;
    }
    if (!user) {
      setFormError("You are not authenticated. Please log in again.");
      return;
    }
    let resolvedStreetId = streetId;
    if (!resolvedStreetId && cityId && street.trim()) {
      try {
        const candidates = await searchStreets(street.trim(), cityId);
        const exact = candidates.find(
          (s) => s.Name.trim().toLowerCase() === street.trim().toLowerCase()
        );
        if (exact) {
          resolvedStreetId = exact.Id;
          setStreetId(exact.Id);
        }
      } catch {
        // Keep existing validation behavior below if lookup fails.
      }
    }

    if (!cityId || !cityQuery.trim() || !resolvedStreetId || logoError) {
      if (!cityId) {
        setFormError("Select a city from the list.");
      } else if (!resolvedStreetId) {
        setFormError("Select a street from the list.");
      } else if (logoError) {
        setFormError(logoError);
      }
      return;
    }

    setIsSubmitting(true);
    let finalLogoUrl = logoUrl;
    const newId = editingId ?? crypto.randomUUID();
    if (logoFile) {
      try {
        finalLogoUrl = await withTimeout(
          uploadCompanyLogo(newId, logoFile),
          "Logo upload"
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown upload error";
        setApiError(`Logo upload failed: ${message}. Saving without logo.`);
        // Fall back to saving without logo.
        finalLogoUrl = undefined;
      }
    }

    if (editingId) {
      const updatedCompany: Company = {
        id: editingId,
        companyKey,
        name: name.trim(),
        domain: domain.trim(),
        usersCount:
          companies.find((company) => company.id === editingId)?.usersCount ?? 0,
        orderVendor,
        streetId: resolvedStreetId,
        street: street.trim(),
        number: number.trim(),
        cityId,
        cityName: cityQuery.trim(),
        logoUrl: finalLogoUrl
      };
      try {
        const next = await withTimeout(
          updateCompany(editingId, updatedCompany),
          "Update company"
        );
        setCompanies(next);
        setApiError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to update company.";
        setApiError(msg);
        setIsSubmitting(false);
        return;
      }
    } else {
      const newCompany: Company = {
        id: newId,
        companyKey,
        name: name.trim(),
        domain: domain.trim(),
        usersCount: 0,
        orderVendor,
        streetId: resolvedStreetId,
        street: street.trim(),
        number: number.trim(),
        cityId,
        cityName: cityQuery.trim(),
        logoUrl: finalLogoUrl
      };
      try {
        const next = await withTimeout(createCompany(newCompany), "Create company");
        setCompanies(next);
        setApiError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to create company.";
        setApiError(msg);
        setIsSubmitting(false);
        return;
      }
    }

    resetForm();
    setIsSubmitting(false);
  };

  const handleEdit = (company: Company) => {
    setEditingId(company.id);
    setCompanyKey(company.companyKey);
    setName(company.name);
    setDomain(company.domain);
    setOrderVendor(company.orderVendor);
    setStreetId(company.streetId ?? null);
    setStreet(company.street);
    setNumber(company.number);
    setCityId(company.cityId);
    setCityQuery(company.cityName);
    setLogoUrl(company.logoUrl);
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    setPendingDeleteId(id);
    setDeletePassword("");
    setDeleteError(null);
  };

  const handleUsersClick = async (event: React.MouseEvent, company: Company) => {
    event.stopPropagation();
    setUsersModalCompany(company);
    setCompanyUsers([]);
    setCompanyUsersError(null);
    setIsLoadingCompanyUsers(true);
    try {
      const items = await fetchCompanyUsers(company.id);
      setCompanyUsers(items);
    } catch (err) {
      setCompanyUsersError(
        err instanceof Error ? err.message : "Failed to load company users."
      );
    } finally {
      setIsLoadingCompanyUsers(false);
    }
  };

  const confirmDelete = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingDeleteId) {
      return;
    }
    if (!deletePassword.trim()) {
      setDeleteError("Enter your password to confirm deletion.");
      return;
    }

    setIsConfirmingDelete(true);
    setDeleteError(null);
    try {
      await confirmPassword(deletePassword);
      const next = await deleteCompany(pendingDeleteId);
      setCompanies(next);
      setApiError(null);
      if (editingId === pendingDeleteId) {
        resetForm();
      }
      closeDeleteModal();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Failed to confirm company deletion."
      );
    } finally {
      setIsConfirmingDelete(false);
    }
  };

  return (
    <section className="panel">
      <h2>Companies</h2>
      <p className="muted">
        Add and manage company profiles for accounts and partnerships.
      </p>
      {apiError && <div className="error">{apiError}</div>}
      {formError && <div className="error">{formError}</div>}
      {!showForm && (
        <button
          type="button"
          className="compact company-new-btn"
          onClick={() => setShowForm(true)}
        >
          New Company
        </button>
      )}
      {showForm && (
        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Foods"
              required
            />
          </label>
          <label className="field">
            <span>Domain</span>
            <input
              type="text"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="acmefoods.com"
              required
            />
          </label>
          <label className="field">
            <span>Order Vendor</span>
            <select
              value={orderVendor}
              onChange={(e) => setOrderVendor(e.target.value as Company["orderVendor"])}
              required
            >
              <option value="10bis">10bis</option>
              <option value="Cibus">Cibus</option>
              <option value="Wolt">Wolt</option>
              <option value="Other">Other</option>
            </select>
          </label>
          <label className="field">
            <span>City</span>
            <div className="autocomplete" ref={cityRef}>
              <input
                type="text"
                value={cityQuery}
                dir="auto"
                onChange={(e) => {
                  setCityQuery(e.target.value);
                  setCityId(null);
                  setStreet("");
                  setStreetId(null);
                  setStreetOptions([]);
                  setIsCityOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setIsCityOpen(false);
                    return;
                  }
                  if (e.key === "Enter" && cityOptions.length > 0) {
                    e.preventDefault();
                    setCityQuery(cityOptions[0].Name);
                    setCityId(cityOptions[0].Id);
                    setStreet("");
                    setStreetId(null);
                    setStreetOptions([]);
                    setCityOptions([]);
                    setIsCityOpen(false);
                  }
                }}
                onFocus={() => setIsCityOpen(true)}
                placeholder="Start typing a city"
                required
              />
              {cityLoading && <div className="muted">Searching...</div>}
              {cityApiError && <div className="error">{cityApiError}</div>}
              {submitAttempted && !cityId && (
                <div className="error">Select a city from the list.</div>
              )}
              {isCityOpen && cityOptions.length > 0 && (
                <div className="dropdown">
                  {cityOptions.map((city) => (
                    <button
                      type="button"
                      key={city.Id}
                      className="dropdown-item"
                      dir="auto"
                      onClick={() => {
                        setCityQuery(city.Name);
                        setCityId(city.Id);
                        setStreet("");
                        setStreetId(null);
                        setStreetOptions([]);
                        setCityOptions([]);
                        setIsCityOpen(false);
                      }}
                    >
                      {city.Name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </label>
          <label className="field">
            <span>Street</span>
            <div className="autocomplete" ref={streetRef}>
              <input
                type="text"
                value={street}
                dir="auto"
                onChange={(e) => {
                  setStreet(e.target.value);
                  setStreetId(null);
                  setIsStreetOpen(true);
                }}
                onFocus={() => setIsStreetOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setIsStreetOpen(false);
                    return;
                  }
                  if (e.key === "Enter" && streetOptions.length > 0) {
                    e.preventDefault();
                    setStreet(streetOptions[0].Name);
                    setStreetId(streetOptions[0].Id);
                    setStreetOptions([]);
                    setIsStreetOpen(false);
                  }
                }}
                placeholder={cityId ? "Start typing a street" : "Select a city first"}
                disabled={!cityId}
                required
              />
              {streetLoading && cityId && <div className="muted">Searching streets...</div>}
              {streetApiError && <div className="error">{streetApiError}</div>}
              {isStreetOpen && streetOptions.length > 0 && (
                <div className="dropdown">
                  {streetOptions.map((streetOption) => (
                    <button
                      type="button"
                      key={streetOption.Id}
                      className="dropdown-item"
                      dir="auto"
                      onClick={() => {
                        setStreet(streetOption.Name);
                        setStreetId(streetOption.Id);
                        setStreetOptions([]);
                        setIsStreetOpen(false);
                      }}
                    >
                      {streetOption.Name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </label>
          <label className="field">
            <span>Number</span>
            <input
              type="text"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="123"
              required
            />
          </label>
          <label className="field logo-upload-field">
            <span>Logo</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleLogoChange}
            />
          </label>
          {logoError && <div className="error">{logoError}</div>}
          <div className="company-form-footer">
            {logoUrl && (
              <div className="logo-preview" aria-label="Logo preview">
                <img src={logoUrl} alt="Company logo preview" />
              </div>
            )}
            <div className="form-actions company-form-actions">
              <button type="submit" disabled={isSubmitting}>
                {isSubmitting && <span className="spinner" aria-hidden="true" />}
                {isSubmitting
                  ? "Saving..."
                  : editingId
                  ? "Update Company"
                  : "Add Company"}
              </button>
              <button type="button" className="ghost" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}
      <div className="company-table-shell">
        <div className="company-table">
          <div className="company-table-row company-table-header">
            <span>Company</span>
            <span>#Users</span>
            <span>Vendor</span>
            <span>Address</span>
            <span>City</span>
            <span>Created</span>
            <span>IDs</span>
            <span>Actions</span>
          </div>
          {companies.length === 0 && (
            <div className="company-table-empty">
              <div className="muted">No companies yet.</div>
            </div>
          )}
          {companies.map((company) => (
            <article className="company-table-row company-table-item" key={company.id}>
              <div className="company-cell company-company-cell" data-label="Company">
                <div className="company-identity">
                  <div className="company-title">
                    <strong>{company.name}</strong>
                    <span className="muted">{company.domain}</span>
                  </div>
                  {company.logoUrl ? (
                    <img
                      className="logo-thumb"
                      src={company.logoUrl}
                      alt={`${company.name} logo`}
                    />
                  ) : (
                    <div className="logo-thumb company-logo-fallback">Logo</div>
                  )}
                </div>
              </div>
              <div className="company-cell company-users-cell" data-label="#Users">
                <button
                  type="button"
                  className="users-count users-count-button"
                  onClick={(event) => void handleUsersClick(event, company)}
                >
                  {company.usersCount ?? 0}
                </button>
              </div>
              <div className="company-cell" data-label="Vendor">
                <span className="vendor-badge">{company.orderVendor || "—"}</span>
              </div>
              <div className="company-cell" data-label="Address">
                {`${company.street || ""} ${company.number || ""}`.trim() || "—"}
              </div>
              <div className="company-cell" data-label="City" dir="auto">
                {company.cityName || "—"}
              </div>
              <div className="company-cell" data-label="Created">
                {formatCreatedDate(company.createdAt)}
              </div>
              <div className="company-cell company-id-cell" data-label="IDs">
                <span>City: {company.cityId ?? "—"}</span>
                <span>Street: {company.streetId ?? "—"}</span>
              </div>
              <div className="company-cell company-actions-cell" data-label="Actions">
                <div className="row-actions">
                  <button type="button" className="ghost" onClick={() => handleEdit(company)}>
                    Edit
                  </button>
                  <button type="button" className="ghost" onClick={() => handleDelete(company.id)}>
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
      {pendingDeleteId && (
        <div className="modal-overlay" onClick={closeDeleteModal}>
          <div className="confirm-modal" onClick={(event) => event.stopPropagation()}>
            <h3>Confirm Company Deletion</h3>
            <p className="muted">
              Enter your login password to permanently delete this company.
            </p>
            <form onSubmit={confirmDelete} className="form">
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                  placeholder="Enter your password"
                  autoFocus
                  required
                />
              </label>
              {deleteError && <div className="error">{deleteError}</div>}
              <div className="form-actions confirm-modal-actions">
                <button type="submit" disabled={isConfirmingDelete}>
                  {isConfirmingDelete ? "Deleting..." : "Delete Company"}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={closeDeleteModal}
                  disabled={isConfirmingDelete}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {usersModalCompany && (
        <div className="modal-overlay" onClick={closeUsersModal}>
          <div className="confirm-modal users-modal" onClick={(event) => event.stopPropagation()}>
            <h3>{usersModalCompany.name} Users</h3>
            <p className="muted">Subscribed users for this company.</p>
            {companyUsersError && <div className="error">{companyUsersError}</div>}
            {isLoadingCompanyUsers ? (
              <div className="muted">Loading users...</div>
            ) : companyUsers.length === 0 ? (
              <div className="muted">No subscribed users found.</div>
            ) : (
              <div className="users-list">
                {companyUsers.map((item, index) => (
                  <div className="users-list-item" key={`${item.userId ?? item.email ?? "user"}-${index}`}>
                    {item.email || item.userId || "Unknown user"}
                  </div>
                ))}
              </div>
            )}
            <div className="form-actions confirm-modal-actions">
              <button type="button" className="ghost" onClick={closeUsersModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ReportsPage() {
  const [reports, setReports] = React.useState<DishReportItem[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [previewImage, setPreviewImage] = React.useState<string | null>(null);
  const [reportToDelete, setReportToDelete] = React.useState<DishReportItem | null>(null);
  const [isDeletingReport, setIsDeletingReport] = React.useState(false);

  React.useEffect(() => {
    const load = async () => {
      try {
        const data = await fetchDishReports();
        setReports(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load reports.");
      }
    };
    void load();
  }, []);

  const formatDate = (value?: string | null) => {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  };

  const formatDateParts = (value?: string | null) => {
    const formatted = formatDate(value);
    if (formatted === "—" || !formatted.includes(",")) {
      return { date: formatted, time: "" };
    }
    const [date, ...time] = formatted.split(",");
    return {
      date: date.trim(),
      time: time.join(",").trim()
    };
  };

  const reasonLabel = (reason: string) =>
    ({
      wrong_photo: "Wrong photo",
      wrong_name: "Wrong name",
      offensive: "Offensive",
      spam_duplicate: "Spam / duplicate",
      wrong_restaurant: "Wrong restaurant",
      other: "Other"
    })[reason] ?? reason;

  const handleDeleteReport = async () => {
    if (!reportToDelete) return;

    setIsDeletingReport(true);
    setError(null);

    try {
      await deleteDishReport(reportToDelete.id);
      setReports((current) => current.filter((item) => item.id !== reportToDelete.id));
      setReportToDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete report.");
    } finally {
      setIsDeletingReport(false);
    }
  };

  return (
    <section className="panel">
      <h2>Dish Reports</h2>
      <p className="muted">Review reported dish images and the reasons submitted by users.</p>
      {error && <div className="error">{error}</div>}
      <div className="reports-table">
        <div className="reports-row reports-header">
          <span>Image</span>
          <span>Dish</span>
          <span>People</span>
          <span>Report</span>
          <span>Dates</span>
          <span>Actions</span>
        </div>
        {reports.length === 0 && (
          <div className="reports-empty">
            <span>No dish reports yet.</span>
          </div>
        )}
        {reports.map((report) => (
          <article className="reports-row reports-item" key={report.id}>
            <div className="report-image-cell" data-label="Image">
              {report.imageUrl ? (
                <button
                  type="button"
                  className="report-image-button"
                  onClick={() => setPreviewImage(report.imageUrl ?? null)}
                >
                  <img
                    className="report-image"
                    src={report.imageUrl}
                    alt={report.dishName ? `${report.dishName} report` : "Reported dish"}
                  />
                </button>
              ) : (
                <div className="report-image report-image-fallback">No image</div>
              )}
            </div>
            <div className="report-dish-cell" data-label="Dish">
              <strong>{report.dishName || "Unknown dish"}</strong>
              <div className="muted">{report.restaurantName || "Unknown restaurant"}</div>
            </div>
            <div className="report-stack-cell" data-label="People">
              <div className="report-stack-item">
                <span className="report-section-label">Reported by</span>
                <span className="report-email">{report.reporterEmail || report.reportedByUserId}</span>
              </div>
              <div className="report-stack-item">
                <span className="report-section-label">Uploaded by</span>
                <span className="report-email">
                  {report.uploadedByEmail || report.uploadedByUserId || "—"}
                </span>
              </div>
            </div>
            <div className="report-stack-cell" data-label="Report">
              <div className="report-stack-item">
                <span className="report-section-label">Reason</span>
                <span className="vendor-badge report-reason-badge">
                  {reasonLabel(report.reason)}
                </span>
              </div>
              <div className="report-stack-item">
                <span className="report-section-label">Free text</span>
                <span className="report-text-value">{report.details || "—"}</span>
              </div>
            </div>
            <div className="report-stack-cell report-dates-cell" data-label="Dates">
              <div className="report-stack-item">
                <span className="report-section-label">Reported</span>
                <div className="report-date-cell">
                  <span>{formatDateParts(report.createdAt).date}</span>
                  {formatDateParts(report.createdAt).time && (
                    <span className="muted">{formatDateParts(report.createdAt).time}</span>
                  )}
                </div>
              </div>
              <div className="report-stack-item">
                <span className="report-section-label">Uploaded</span>
                <div className="report-date-cell">
                  <span>{formatDateParts(report.dishCreatedAt).date}</span>
                  {formatDateParts(report.dishCreatedAt).time && (
                    <span className="muted">{formatDateParts(report.dishCreatedAt).time}</span>
                  )}
                </div>
              </div>
            </div>
            <div className="report-actions-cell" data-label="Actions">
              <button
                type="button"
                className="ghost danger-button"
                onClick={() => setReportToDelete(report)}
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
      {reportToDelete && (
        <div className="modal-overlay" onClick={() => (isDeletingReport ? undefined : setReportToDelete(null))}>
          <div className="confirm-modal" onClick={(event) => event.stopPropagation()}>
            <h3>Delete Report</h3>
            <p className="muted">
              Remove the report for <strong>{reportToDelete.dishName || "this dish"}</strong>?
              The dish itself will stay in the app.
            </p>
            <div className="form-actions confirm-modal-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => setReportToDelete(null)}
                disabled={isDeletingReport}
              >
                Cancel
              </button>
              <button type="button" className="danger-button" onClick={handleDeleteReport} disabled={isDeletingReport}>
                {isDeletingReport ? "Deleting..." : "Delete Report"}
              </button>
            </div>
          </div>
        </div>
      )}
      {previewImage && (
        <div className="modal-overlay" onClick={() => setPreviewImage(null)}>
          <div className="image-modal" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="ghost image-modal-close"
              onClick={() => setPreviewImage(null)}
            >
              Close
            </button>
            <img className="image-modal-preview" src={previewImage} alt="Reported dish preview" />
          </div>
        </div>
      )}
    </section>
  );
}

function SettingsPage() {
  return (
    <section className="panel">
      <h2>Settings</h2>
      <p className="muted">Configure roles, notifications, and integrations.</p>
      <div className="settings-grid">
        <div className="setting">
          <span>Role Templates</span>
          <button className="ghost">Edit</button>
        </div>
        <div className="setting">
          <span>Notification Rules</span>
          <button className="ghost">Edit</button>
        </div>
        <div className="setting">
          <span>Audit Exports</span>
          <button className="ghost">Configure</button>
        </div>
      </div>
    </section>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/*"
          element={
            <ProtectedRoute>
              <Layout>
                <Routes>
                  <Route path="/" element={<Navigate to="/companies" replace />} />
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/users" element={<UsersPage />} />
                  <Route path="/companies" element={<CompaniesPage />} />
                  <Route path="/groups" element={<GroupsPage />} />
                  <Route path="/content" element={<ContentPage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/errors" element={<ErrorMonitoringPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Routes>
              </Layout>
            </ProtectedRoute>
          }
        />
      </Routes>
    </AuthProvider>
  );
}
