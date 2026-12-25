using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MytechERP.Application.Interfaces;
using System;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/reviews")]
    [ApiController]
    [Authorize]
    public class ReviewsController : ControllerBase
    {
        private readonly IGoogleReviewService _reviewService;

        public ReviewsController(IGoogleReviewService reviewService)
        {
            _reviewService = reviewService;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll()
        {
            var list = await _reviewService.GetAllAsync();
            return Ok(list);
        }

        [HttpGet("job/{workOrderId}")]
        public async Task<IActionResult> GetByJob(int workOrderId)
        {
            var row = await _reviewService.GetByWorkOrderAsync(workOrderId);
            return Ok(new { sent = row != null && row.Status == "Sent", request = row });
        }

        [HttpPost("send/{workOrderId}")]
        public async Task<IActionResult> SendManual(int workOrderId)
        {
            try
            {
                var row = await _reviewService.TriggerOnJobCompletedAsync(workOrderId, forceManual: true);
                if (row == null) return NotFound(new { error = "Work order not found." });
                return Ok(row);
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }
    }
}
