using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class TenantScope : ITenantScope
    {
        private static readonly AsyncLocal<int?> _ambientTenant = new();
        public int? CurrentTenantId => _ambientTenant.Value;

        public IDisposable Begin(int tenantId)
        {
            var prev = _ambientTenant.Value;
            _ambientTenant.Value = tenantId;
            return new ScopeGuard(prev);
        }

        private sealed class ScopeGuard : IDisposable
        {
            private readonly int? _prev;
            private bool _disposed;
            public ScopeGuard(int? prev) => _prev = prev;
            public void Dispose()
            {
                if (_disposed) return;
                _disposed = true;
                _ambientTenant.Value = _prev;
            }
        }
    }

    public class CurrentUserService : ICurrentUserService
    {
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ITenantScope _tenantScope;

        public CurrentUserService(IHttpContextAccessor httpContextAccessor, IServiceScopeFactory scopeFactory, ITenantScope tenantScope)
        {
            _httpContextAccessor = httpContextAccessor;
            _scopeFactory = scopeFactory;
            _tenantScope = tenantScope;
        }

        public string? UserId => _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.NameIdentifier);

        public string? Role => _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.Role);

        public int? TenantId
        {
            get
            {
                if (_tenantScope.CurrentTenantId.HasValue) return _tenantScope.CurrentTenantId;
                var claim = _httpContextAccessor.HttpContext?.User?.FindFirst("TenantId")?.Value;
                if (!string.IsNullOrEmpty(claim) && int.TryParse(claim, out int result))
                {
                    return result;
                }
                return null;
            }
        }

        public async Task<Tenant?> GetCurrentTenantAsync()
        {
            if (TenantId == null) return null;
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            return await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == TenantId.Value);
        }
    }
}
