using System;

namespace MytechERP.Application.Interfaces
{
    /// <summary>Ambient tenant scope for HMAC-verified server-to-server webhooks that run without a browser JWT.</summary>
    public interface ITenantScope
    {
        int? CurrentTenantId { get; }
        IDisposable Begin(int tenantId);
    }
}
