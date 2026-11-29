using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace MytechERP.domain.Enums
{
    public enum WorkOrderStatus
    {
        Created = 0,
        Assigned = 1,
        Initialized = 2,
        InProgress = 3,
        Completed = 4,
        PendingApproval = 5,
        Approved = 6,
        Rejected = 7,
        Cancelled = 8,
        WaitingForParts = 9,
        Unscheduled = 10,
        PendingQuote = 11,
        NoShow = 12,
        CompletedAdditionalWork = 13,
        /// <summary>
        /// End-of-day pushback: job was not completed today.
        /// System automatically sets IsPriority = true when this status is applied.
        /// Job returns to the unassigned queue at the top.
        /// </summary>
        NotDone = 14
    }
}
