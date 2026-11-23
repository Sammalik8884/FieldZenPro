using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using MytechERP.Application.Interfaces;

namespace MyTechERP.Infrastructure.Services
{
    public class MuseService : IMuseService
    {
        private readonly HttpClient _http;
        private readonly string _baseUrl;
        private readonly string _apiKey;
        private readonly string _model;

        public MuseService(HttpClient http, IConfiguration config)
        {
            _http = http;
            _baseUrl = config["MuseAI:BaseUrl"] ?? "CONFIGURE_IN_AZURE_APP_SERVICE";
            _apiKey = config["MuseAI:ApiKey"] ?? "CONFIGURE_IN_AZURE_APP_SERVICE";
            _model = config["MuseAI:Model"] ?? "meta:chat:muse-spark-1.3";
        }

        public bool IsConfigured =>
            !string.IsNullOrEmpty(_baseUrl) &&
            _baseUrl != "CONFIGURE_IN_AZURE_APP_SERVICE" &&
            !string.IsNullOrEmpty(_apiKey) &&
            _apiKey != "CONFIGURE_IN_AZURE_APP_SERVICE";

        public async Task<string> ChatAsync(string message, string? context = null)
        {
            if (!IsConfigured)
                return "Muse AI is not configured yet. Please add your API key in Azure App Service settings.";

            var systemPrompt = "You are Muse, a helpful AI assistant integrated with FieldZenPro field service management software. " +
                "You help Mark manage his small engine repair business. You have access to work order data, customer information, " +
                "and can help with scheduling, routing, and business operations.";

            if (!string.IsNullOrEmpty(context))
                systemPrompt += $"\n\nCurrent context from FieldZenPro:\n{context}";

            var payload = new
            {
                model = _model,
                messages = new[]
                {
                    new { role = "system", content = systemPrompt },
                    new { role = "user", content = message }
                },
                max_tokens = 2048,
                temperature = 0.7
            };

            var json = JsonSerializer.Serialize(payload);
            var request = new HttpRequestMessage(HttpMethod.Post, $"{_baseUrl.TrimEnd('/')}/chat/completions");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var response = await _http.SendAsync(request);
            var responseBody = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
                return $"Muse API error ({response.StatusCode}): {responseBody}";

            using var doc = JsonDocument.Parse(responseBody);
            return doc.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
                .GetString() ?? "No response from Muse.";
        }

        public async Task<MuseOutlierResult> IdentifyOutliersAsync(List<RoutingJobDto> jobs)
        {
            if (!IsConfigured)
                return new MuseOutlierResult { Reasoning = "Muse AI not configured.", OutlierIds = new List<int>() };

            var jobList = string.Join("\n", jobs.Select(j =>
                $"ID:{j.Id} | WO-{j.WoNumber} | {j.CustomerName} | {j.Address} | {j.Description} | {j.DaysSinceCreated} days old"));

            var prompt = $@"You are helping plan a field service route in Maine, USA. 
Below is a list of service jobs with their locations. Identify which jobs are geographically distant outliers 
that would be inefficient to include in this week's route with the others. 
Return ONLY a JSON object in this format: {{""outlierIds"": [list of ID numbers], ""reasoning"": ""brief explanation""}}

Jobs:
{jobList}

Consider a job an outlier if it is significantly farther from the main cluster of jobs than the others.";

            var message = await ChatAsync(prompt);

            try
            {
                // Try to extract JSON from the response
                var start = message.IndexOf('{');
                var end = message.LastIndexOf('}');
                if (start >= 0 && end > start)
                {
                    var jsonPart = message.Substring(start, end - start + 1);
                    using var doc = JsonDocument.Parse(jsonPart);
                    var root = doc.RootElement;
                    var ids = root.GetProperty("outlierIds").EnumerateArray().Select(x => x.GetInt32()).ToList();
                    var reasoning = root.TryGetProperty("reasoning", out var r) ? r.GetString() ?? "" : "";
                    return new MuseOutlierResult { OutlierIds = ids, Reasoning = reasoning };
                }
            }
            catch { /* fall through */ }

            return new MuseOutlierResult { OutlierIds = new List<int>(), Reasoning = message };
        }
    }
}
