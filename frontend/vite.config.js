import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import path from "path";
// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        {
            name: 'html-rewrite',
            configureServer: function (server) {
                var spaPrefixes = ['/app', '/try', '/super-admin', '/hrm-integration', '/login', '/signup', '/forgot-password', '/reset-password', '/dashboard', '/customers', '/sites', '/import', '/chase-list', '/company-setup', '/categories', '/products', '/quotations', '/contracts', '/users', '/payroll', '/checklists', '/audit-logs', '/sync-dashboard', '/subscription', '/support', '/assets', '/work-orders', '/inventory', '/procurement', '/invoices', '/weekly-report', '/my-jobs', '/photo-upload', '/job', '/portal'];
                var cleanStaticPages = ['/enterprise-hrm', '/enterprise-erp', '/blog', '/about', '/privacy', '/terms', '/security', '/field-service-roi-calculator', '/field-service-software-cost-calculator'];
                server.middlewares.use(function (req, _res, next) {
                    var urlPath = (req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';
                    if (urlPath === '/') {
                        req.url = '/index.html';
                    }
                    else if (cleanStaticPages.includes(urlPath)) {
                        req.url = "".concat(urlPath, ".html");
                    }
                    else if (spaPrefixes.some(function (p) { return urlPath === p || urlPath.startsWith(p + '/'); })) {
                        req.url = '/app.html';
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
