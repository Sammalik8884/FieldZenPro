import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import path from "path";
import fs from "fs";
// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        {
            name: 'html-rewrite',
            configureServer: function (server) {
                var publicDir = path.resolve(__dirname, 'public');
                var exactSpaRoutes = ['/products', '/assets'];
                var spaPrefixes = ['/app', '/try', '/super-admin', '/messages', '/estimate', '/pay', '/login', '/signup', '/forgot-password', '/reset-password', '/dashboard', '/customers', '/sites', '/import', '/chase-list', '/company-setup', '/categories', '/quotations', '/contracts', '/users', '/payroll', '/checklists', '/audit-logs', '/sync-dashboard', '/subscription', '/support', '/work-orders', '/inventory', '/procurement', '/invoices', '/weekly-report', '/my-jobs', '/photo-upload', '/job', '/portal'];
                server.middlewares.use(function (req, _res, next) {
                    var rawUrl = req.url || '/';
                    var qIdx = rawUrl.indexOf('?');
                    var qs = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
                    var pathname = (qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl);
                    if (pathname.startsWith('/@') || pathname.startsWith('/src/') || pathname.startsWith('/node_modules/') || pathname.startsWith('/api/')) {
                        return next();
                    }
                    var urlPath = pathname.replace(/\/+$/, '') || '/';
                    if (urlPath === '/') {
                        req.url = '/index.html' + qs;
                        return next();
                    }
                    // 1. Serve exact static assets in public/ untouched (/products/*.PNG, /assets/fzp-pip.js, logos, CSVs, etc.)
                    var decodedRel = urlPath.replace(/^\/+/, '');
                    try {
                        decodedRel = decodeURIComponent(decodedRel);
                    }
                    catch ( /* ignore */_a) { /* ignore */ }
                    var exactPublicPath = path.join(publicDir, decodedRel);
                    if (fs.existsSync(exactPublicPath) && fs.statSync(exactPublicPath).isFile()) {
                        return next();
                    }
                    // 2. Match Vercel cleanUrls: true for all static HTML pages in public/ & public/designs/
                    var htmlCandidate = path.join(publicDir, decodedRel + '.html');
                    if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
                        req.url = "".concat(urlPath, ".html").concat(qs);
                        return next();
                    }
                    var dirIndexCandidate = path.join(publicDir, decodedRel, 'index.html');
                    if (fs.existsSync(dirIndexCandidate) && fs.statSync(dirIndexCandidate).isFile()) {
                        req.url = "".concat(urlPath, "/index.html").concat(qs);
                        return next();
                    }
                    // 3. SPA routes -> /app.html
                    if (exactSpaRoutes.includes(urlPath) || spaPrefixes.some(function (p) { return urlPath === p || urlPath.startsWith(p + '/'); })) {
                        req.url = '/app.html' + qs;
                    }
                    next();
                });
            }
        }
    ],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        }
    },
    build: {
        rollupOptions: {
            input: {
                app: path.resolve(__dirname, 'app.html'),
            },
        },
    },
    server: {
        port: 5175,
        proxy: {
            '/api': {
                target: 'http://127.0.0.1:5279',
                changeOrigin: true,
                secure: false,
            }
        }
    }
});
