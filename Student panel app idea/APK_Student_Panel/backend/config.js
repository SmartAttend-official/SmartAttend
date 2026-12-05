// SmartAttend Central Configuration (Student Mobile App / PWA)
(function() {
    // Priority: custom override -> default production URL
    const customUrl = (typeof localStorage !== 'undefined' && localStorage.getItem('smartattend_server_url')) || '';
    const SCRIPT_URL = customUrl || 'https://smartattend-o2te.onrender.com';

    window.SMART_ATTEND_CONFIG = {
        SCRIPT_URL: SCRIPT_URL
    };

    // Automatic Server Warmup (Zero-Latency Pre-Warming Engine)
    // Pings /health in the background as soon as the app opens so the server
    // and TCP/TLS socket are warm before the student taps Sign In.
    if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
        try {
            window.fetch(`${SCRIPT_URL}/health`, { method: 'GET', keepalive: true })
                .then(r => r.json())
                .catch(() => {});
        } catch (_) {}
    }
})();

// Global fetch interceptor to automatically inject JWT authentication headers
(function() {
    const originalFetch = window.fetch;
    window.fetch = async function(resource, init = {}) {
        const urlStr = typeof resource === 'string' ? resource : (resource && resource.url) || '';
        const targetUrl = window.SMART_ATTEND_CONFIG.SCRIPT_URL;

        if (urlStr.startsWith(targetUrl) || urlStr.startsWith('?') || urlStr.startsWith('/')) {
            // Retrieve token from sessionStorage or localStorage
            const token = sessionStorage.getItem('smartattend_token') ||
                          localStorage.getItem('smartattend_token') ||
                          sessionStorage.getItem('token') ||
                          localStorage.getItem('token') ||
                          sessionStorage.getItem('sessionToken');
            if (token) {
                init.headers = init.headers || {};
                if (init.headers instanceof Headers) {
                    if (!init.headers.has('Authorization')) init.headers.set('Authorization', `Bearer ${token}`);
                } else if (Array.isArray(init.headers)) {
                    if (!init.headers.some(h => h[0].toLowerCase() === 'authorization')) init.headers.push(['Authorization', `Bearer ${token}`]);
                } else {
                    if (!init.headers['Authorization'] && !init.headers['authorization']) init.headers['Authorization'] = `Bearer ${token}`;
                }
            }
        }
        return originalFetch(resource, init);
    };
})();
