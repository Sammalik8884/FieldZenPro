using MytechERP.Application.Interfaces;
using MytechERP.domain.Enums;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class WorkFlowService : IWorkflowService
    {
        private readonly Dictionary<WorkOrderStatus, List<WorkOrderStatus>> _allowedTransitions = new()
        {
            { WorkOrderStatus.Created,         new() { WorkOrderStatus.Assigned, WorkOrderStatus.Unscheduled, WorkOrderStatus.Cancelled } },
            { WorkOrderStatus.Unscheduled,     new() { WorkOrderStatus.Created, WorkOrderStatus.Assigned, WorkOrderStatus.Cancelled } },
            { WorkOrderStatus.Assigned,        new() { WorkOrderStatus.Unscheduled, WorkOrderStatus.Created, WorkOrderStatus.Initialized, WorkOrderStatus.InProgress, WorkOrderStatus.Completed, WorkOrderStatus.WaitingForParts, WorkOrderStatus.PendingQuote, WorkOrderStatus.Cancelled, WorkOrderStatus.NotDone } },
            { WorkOrderStatus.Initialized,     new() { WorkOrderStatus.InProgress, WorkOrderStatus.Completed, WorkOrderStatus.WaitingForParts, WorkOrderStatus.PendingQuote, WorkOrderStatus.Cancelled, WorkOrderStatus.NotDone } },
            { WorkOrderStatus.InProgress,      new() { WorkOrderStatus.Completed, WorkOrderStatus.WaitingForParts, WorkOrderStatus.PendingQuote, WorkOrderStatus.PendingApproval, WorkOrderStatus.Cancelled, WorkOrderStatus.NotDone } },
            { WorkOrderStatus.WaitingForParts, new() { WorkOrderStatus.Unscheduled, WorkOrderStatus.InProgress, WorkOrderStatus.Completed, WorkOrderStatus.PendingQuote, WorkOrderStatus.Cancelled } },
            { WorkOrderStatus.PendingQuote,    new() { WorkOrderStatus.Unscheduled, WorkOrderStatus.InProgress, WorkOrderStatus.Completed, WorkOrderStatus.WaitingForParts, WorkOrderStatus.Cancelled } },
            { WorkOrderStatus.PendingApproval, new() { WorkOrderStatus.Approved, WorkOrderStatus.Rejected } },
            { WorkOrderStatus.Approved,        new() { WorkOrderStatus.Completed } },
            { WorkOrderStatus.Rejected,        new() { WorkOrderStatus.Assigned, WorkOrderStatus.InProgress } },
            { WorkOrderStatus.Cancelled,       new() { WorkOrderStatus.Unscheduled } },
            { WorkOrderStatus.Completed,               new() { WorkOrderStatus.InProgress, WorkOrderStatus.Unscheduled, WorkOrderStatus.PendingQuote, WorkOrderStatus.WaitingForParts } },
            // NoShow is reversible — customer may call back so technician can reassign to any active status
            { WorkOrderStatus.NoShow,                  new() { WorkOrderStatus.Completed, WorkOrderStatus.CompletedAdditionalWork, WorkOrderStatus.InProgress, WorkOrderStatus.WaitingForParts, WorkOrderStatus.PendingQuote, WorkOrderStatus.Assigned } },
            // CompletedAdditionalWork is also reassignable in case technician tapped it by mistake
            { WorkOrderStatus.CompletedAdditionalWork, new() { WorkOrderStatus.Completed, WorkOrderStatus.NoShow, WorkOrderStatus.InProgress, WorkOrderStatus.WaitingForParts, WorkOrderStatus.PendingQuote, WorkOrderStatus.Assigned } },
            // NotDone (end-of-day pushback): job returns to unassigned queue as Priority
            { WorkOrderStatus.NotDone, new() { WorkOrderStatus.Assigned, WorkOrderStatus.Unscheduled, WorkOrderStatus.Created, WorkOrderStatus.InProgress } }
        };
        public bool CanTransition(WorkOrderStatus current, WorkOrderStatus target)
        {
            if (_allowedTransitions.ContainsKey(current))
            {
                return _allowedTransitions[current].Contains(target);
            }
            return false;
        }
        public void ValidateTransition(WorkOrderStatus current, WorkOrderStatus target)
        {
            if (current == target) return; // Same status = no-op, always allowed
            if (!CanTransition(current, target))
            {
                throw new InvalidOperationException($"Illegal State Transition: Cannot move from '{current}' to '{target}'.");
            }
        }
    }

}
