import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AppShell } from "./components/layout/AppShell";
import { MotionConfig } from "framer-motion";
import { PreferencesProvider } from "./hooks/usePreferences";
import { ToastProvider } from "./components/common/Toaster";
import { FileHandoffProvider } from "./hooks/useFileHandoff";
import { PwaProvider } from "./components/layout/PwaProvider";
import Dashboard from "./pages/dashboard/Dashboard";
import NotFound from "./pages/NotFound";
const AllTools = lazy(() => import("./pages/all-tools/AllTools"));
const CategoryPage = lazy(() => import("./pages/category/CategoryPage"));
const Workspace = lazy(() => import("./pages/workspace/Workspace"));
const ToolPage = lazy(() => import("./pages/tool/ToolPage"));
const Settings = lazy(() => import("./pages/settings/Settings"));
const QrResolve = lazy(() => import("./pages/QrResolve"));
const Favourites = lazy(() => import("./pages/Library").then((m) => ({ default: m.FavouritesPage })));
const Recent = lazy(() => import("./pages/Library").then((m) => ({ default: m.RecentPage })));
function PageFallback() {
	return (
		<div className="flex h-64 items-center justify-center text-muted">
			<Loader2 className="h-5 w-5 animate-spin" />
		</div>
	);
}
export default function App() {
	return (
		<MotionConfig reducedMotion="user">
			<PreferencesProvider>
				<ToastProvider>
					<PwaProvider>
						<FileHandoffProvider>
							<BrowserRouter>
								<Suspense fallback={<PageFallback />}>
									<Routes>
										<Route path="q/:id" element={<QrResolve />} />
										<Route element={<AppShell />}>
											<Route index element={<Dashboard />} />
											<Route path="tools" element={<AllTools />} />
											<Route path="tools/:category" element={<CategoryPage />} />
											<Route path="workspace/:category" element={<Workspace />} />
											<Route path="tool/:toolId" element={<ToolPage />} />
											<Route path="favourites" element={<Favourites />} />
											<Route path="recent" element={<Recent />} />
											<Route path="settings" element={<Settings />} />
											<Route path="*" element={<NotFound />} />
										</Route>
									</Routes>
								</Suspense>
							</BrowserRouter>
						</FileHandoffProvider>
					</PwaProvider>
				</ToastProvider>
			</PreferencesProvider>
		</MotionConfig>
	);
}
