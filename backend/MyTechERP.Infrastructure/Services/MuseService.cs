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
        private readonly string _provider;
        private readonly string _baseUrl;
        private readonly string _apiKey;
        private readonly string _model;

        public MuseService(HttpClient http, IConfiguration config)
        {
            _http = http;
            _apiKey = FirstConfigured(config["MuseAI:ApiKey"], config["AI:ApiKey"]) ?? string.Empty;
            _provider = FirstConfigured(config["MuseAI:Provider"], config["AI:Provider"]) ?? string.Empty;
            var configuredBase = FirstConfigured(config["MuseAI:BaseUrl"], config["AI:BaseUrl"]);
            var configuredModel = FirstConfigured(config["MuseAI:Model"], config["AI:Model"]);

            bool isGemini = IsGeminiMode(_provider, _apiKey, configuredBase);
            if (isGemini)
            {
                _baseUrl = string.IsNullOrWhiteSpace(configuredBase)
                    ? "https://generativelanguage.googleapis.com/v1beta"
                    : configuredBase.Trim().TrimEnd('/');
                _model = string.IsNullOrWhiteSpace(configuredModel) || configuredModel.StartsWith("meta:", StringComparison.OrdinalIgnoreCase)
                    ? "gemini-3.5-flash-lite"
                    : configuredModel.Trim();
                _provider = "Gemini";
            }
            else
            {
                _baseUrl = configuredBase ?? string.Empty;
                _model = string.IsNullOrWhiteSpace(configuredModel) ? "gpt-4o-mini" : configuredModel.Trim();
                _provider = "OpenAI";
            }
        }

        private static string? FirstConfigured(params string?[] candidates)
        {
            foreach (var c in candidates)
            {
                if (!string.IsNullOrWhiteSpace(c) &&
                    !string.Equals(c.Trim(), "CONFIGURE_IN_AZURE_APP_SERVICE", StringComparison.OrdinalIgnoreCase))
                {
                    return c.Trim();
                }
            }
            return null;
        }

        private static bool IsGeminiMode(string provider, string apiKey, string? baseUrl)
        {
            if (string.Equals(provider, "Gemini", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(provider, "Google", StringComparison.OrdinalIgnoreCase))
                return true;

            if (!string.IsNullOrWhiteSpace(baseUrl) &&
                baseUrl.Contains("generativelanguage.googleapis.com", StringComparison.OrdinalIgnoreCase))
                return true;

            if (!string.IsNullOrWhiteSpace(apiKey) &&
                (apiKey.StartsWith("AQ.", StringComparison.OrdinalIgnoreCase) ||
                 apiKey.StartsWith("AIza", StringComparison.OrdinalIgnoreCase)))
                return true;

            return false;
        }

        public bool IsConfigured =>
            !string.IsNullOrWhiteSpace(_apiKey) &&
            (string.Equals(_provider, "Gemini", StringComparison.OrdinalIgnoreCase) || !string.IsNullOrWhiteSpace(_baseUrl));

        public async Task<string> ChatAsync(string message, string? context = null)
        {
            if (!IsConfigured)
                return "Muse AI is not configured yet. Please add your API key in Azure App Service settings.";

            var systemPrompt = "You are Muse, the live AI dispatch, routing, quoting, and operations copilot integrated into FieldZenPro field service management software. " +
                "You help dispatchers, owners, and technicians manage work orders, customer communication, scheduling, route optimization, and billing accurately based on live workspace data. " +
                "Write in clean plain business English without markdown hashes (#, ###), asterisks (*, **), dividers (---), backticks (`), or emojis; use simple section titles and • bullet points.";

            if (!string.IsNullOrEmpty(context))
                systemPrompt += $"\n\nCurrent context from FieldZenPro:\n{context}";

            if (string.Equals(_provider, "Gemini", StringComparison.OrdinalIgnoreCase))
            {
                return await ChatGeminiAsync(systemPrompt, message);
            }

            var payload = new
            {
                model = _model,
                messages = new[]
                {
                    new { role = "system", content = systemPrompt },
                    new { role = "user", content = message }
                },
                max_tokens = 2048,
                temperature = 0.4
            };

            var json = JsonSerializer.Serialize(payload);
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{_baseUrl.TrimEnd('/')}/chat/completions");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            using var response = await _http.SendAsync(request);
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

        private async Task<string> ChatGeminiAsync(string systemPrompt, string message)
        {
            var turn = await CompleteGeminiTurnInternalAsync(systemPrompt, message, null, null);
            return !string.IsNullOrWhiteSpace(turn.TextReply) ? turn.TextReply : "No response from Muse.";
        }

        public async Task<MuseAgentTurnResult> CompleteAgentTurnAsync(
            string systemInstruction,
            string userMessage,
            IReadOnlyList<object> geminiToolDeclarations,
            Func<string, string, Task<string?>>? readToolExecutor = null)
        {
            if (!IsConfigured)
                return new MuseAgentTurnResult { UsedLlm = false };

            if (string.Equals(_provider, "Gemini", StringComparison.OrdinalIgnoreCase))
            {
                return await CompleteGeminiTurnInternalAsync(systemInstruction, userMessage, geminiToolDeclarations, readToolExecutor);
            }

            var fallbackText = await ChatAsync(userMessage, systemInstruction);
            return new MuseAgentTurnResult
            {
                UsedLlm = true,
                TextReply = fallbackText
            };
        }

        private static List<object> StripThoughtSignaturesForFallback(IReadOnlyList<object> rawContents)
        {
            var cleaned = new List<object>(rawContents.Count);
            foreach (var item in rawContents)
            {
                if (item is not JsonElement je || je.ValueKind != JsonValueKind.Object)
                {
                    cleaned.Add(item);
                    continue;
                }

                var role = je.TryGetProperty("role", out var rEl) ? (rEl.GetString() ?? "user") : "user";
                if (!je.TryGetProperty("parts", out var partsEl) || partsEl.ValueKind != JsonValueKind.Array)
                {
                    cleaned.Add(item);
                    continue;
                }

                var cleanParts = new List<object>();
                foreach (var p in partsEl.EnumerateArray())
                {
                    if (p.TryGetProperty("thought", out var thEl) && thEl.ValueKind == JsonValueKind.True)
                        continue;

                    if (p.TryGetProperty("functionCall", out var fcEl))
                    {
                        var fnName = fcEl.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                        var argsObj = fcEl.TryGetProperty("args", out var aEl)
                            ? JsonSerializer.Deserialize<JsonElement>(aEl.GetRawText())
                            : JsonSerializer.Deserialize<JsonElement>("{}");
                        if (!string.IsNullOrWhiteSpace(fnName))
                            cleanParts.Add(new { functionCall = new { name = fnName, args = argsObj } });
                    }
                    else if (p.TryGetProperty("text", out var tEl))
                    {
                        var txt = tEl.GetString();
                        if (!string.IsNullOrEmpty(txt))
                            cleanParts.Add(new { text = txt });
                    }
                }

                if (cleanParts.Count > 0)
                    cleaned.Add(new { role, parts = cleanParts });
            }
            return cleaned;
        }

        private async Task<MuseAgentTurnResult> CompleteGeminiTurnInternalAsync(
            string systemPrompt,
            string message,
            IReadOnlyList<object>? toolDecls,
            Func<string, string, Task<string?>>? readToolExecutor)
        {
            const int MaxToolTurns = 4;
            var baseModels = new[]
                {
                    _model,
                    "gemini-3.5-flash-lite",
                    "gemini-flash-lite-latest",
                    "gemini-2.5-flash-lite",
                    "gemini-2.5-flash",
                    "gemini-3.1-flash-lite"
                }
                .Where(m => !string.IsNullOrWhiteSpace(m))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();

            var contents = new List<object>
            {
                new
                {
                    role = "user",
                    parts = new object[] { new { text = message } }
                }
            };

            var finalResult = new MuseAgentTurnResult { UsedLlm = false };
            string? pinnedModel = null;
            string lastError = string.Empty;

            for (int turn = 0; turn <= MaxToolTurns; turn++)
            {
                var orderedModels = new List<string>();
                if (!string.IsNullOrWhiteSpace(pinnedModel))
                    orderedModels.Add(pinnedModel!);
                foreach (var m in baseModels)
                {
                    if (!orderedModels.Any(x => string.Equals(x, m, StringComparison.OrdinalIgnoreCase)))
                        orderedModels.Add(m);
                }

                string? turnBody = null;
                string? turnModel = null;

                for (int i = 0; i < orderedModels.Count; i++)
                {
                    var candidate = orderedModels[i];
                    bool hasNext = i < orderedModels.Count - 1;
                    bool switchedFromPinned = !string.IsNullOrWhiteSpace(pinnedModel) &&
                                              !string.Equals(candidate, pinnedModel, StringComparison.OrdinalIgnoreCase);

                    var payloadDict = new Dictionary<string, object>
                    {
                        ["system_instruction"] = new
                        {
                            parts = new[] { new { text = systemPrompt } }
                        },
                        ["contents"] = switchedFromPinned ? StripThoughtSignaturesForFallback(contents) : contents,
                        ["generationConfig"] = new
                        {
                            temperature = 0.15,
                            maxOutputTokens = 2048
                        }
                    };

                    if (toolDecls != null && toolDecls.Count > 0 && turn < MaxToolTurns)
                    {
                        payloadDict["tools"] = new[]
                        {
                            new { functionDeclarations = toolDecls }
                        };
                    }

                    var json = JsonSerializer.Serialize(payloadDict);
                    var url = $"{_baseUrl.TrimEnd('/')}/models/{Uri.EscapeDataString(candidate)}:generateContent?key={Uri.EscapeDataString(_apiKey)}";

                    int maxAttempts = i == 0 ? 2 : 1;
                    for (int attempt = 0; attempt < maxAttempts; attempt++)
                    {
                        try
                        {
                            using var req = new HttpRequestMessage(HttpMethod.Post, url)
                            {
                                Content = new StringContent(json, Encoding.UTF8, "application/json")
                            };

                            using var resp = await _http.SendAsync(req);
                            var body = await resp.Content.ReadAsStringAsync();
                            if (resp.IsSuccessStatusCode)
                            {
                                turnBody = body;
                                turnModel = candidate;
                                break;
                            }

                            int code = (int)resp.StatusCode;
                            lastError = $"Muse API error ({code})";
                            if ((code == 429 || code == 503) && attempt + 1 < maxAttempts)
                            {
                                await Task.Delay(1100);
                                continue;
                            }
                            if (hasNext && (code == 400 || code == 404 || code == 429 || code >= 500))
                            {
                                if (code == 429) await Task.Delay(600);
                                break;
                            }
                            return new MuseAgentTurnResult { UsedLlm = false, TextReply = lastError };
                        }
                        catch
                        {
                            if (hasNext) break;
                        }
                    }

                    if (turnBody != null)
                        break;
                }

                if (turnBody == null)
                    return finalResult.UsedLlm ? finalResult : new MuseAgentTurnResult { UsedLlm = false, TextReply = lastError };

                pinnedModel ??= turnModel;
                finalResult.UsedLlm = true;

                using var doc = JsonDocument.Parse(turnBody);
                if (!doc.RootElement.TryGetProperty("candidates", out var candidates) ||
                    candidates.ValueKind != JsonValueKind.Array ||
                    candidates.GetArrayLength() == 0 ||
                    !candidates[0].TryGetProperty("content", out var modelContent) ||
                    !modelContent.TryGetProperty("parts", out var parts) ||
                    parts.ValueKind != JsonValueKind.Array)
                {
                    break;
                }

                var sb = new StringBuilder();
                var turnFunctionCalls = new List<(string Name, string ArgsJson)>();

                foreach (var p in parts.EnumerateArray())
                {
                    if (p.TryGetProperty("functionCall", out var fc))
                    {
                        var fnName = fc.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                        var argsJson = fc.TryGetProperty("args", out var aEl) ? aEl.GetRawText() : "{}";
                        if (!string.IsNullOrWhiteSpace(fnName))
                            turnFunctionCalls.Add((fnName, argsJson));
                    }
                    else if (p.TryGetProperty("text", out var t))
                    {
                        if (p.TryGetProperty("thought", out var thEl) && thEl.ValueKind == JsonValueKind.True)
                            continue;
                        var txt = t.GetString();
                        if (!string.IsNullOrEmpty(txt))
                        {
                            if (sb.Length > 0) sb.AppendLine();
                            sb.Append(txt);
                        }
                    }
                }

                if (sb.Length > 0)
                    finalResult.TextReply = sb.ToString().Trim();

                if (turnFunctionCalls.Count == 0 || turn >= MaxToolTurns)
                    break;

                bool executedAnyReadTool = false;
                var responseParts = new List<object>();

                foreach (var (fnName, argsJson) in turnFunctionCalls)
                {
                    string? readResultJson = null;
                    if (readToolExecutor != null && fnName.StartsWith("query_", StringComparison.OrdinalIgnoreCase))
                    {
                        executedAnyReadTool = true;
                        try
                        {
                            readResultJson = await readToolExecutor(fnName, argsJson);
                        }
                        catch (Exception ex)
                        {
                            readResultJson = JsonSerializer.Serialize(new { error = ex.Message });
                        }
                    }
                    else
                    {
                        finalResult.ToolCalls.Add(new MuseToolCallItem
                        {
                            Name = fnName,
                            ArgumentsJson = argsJson
                        });
                        readResultJson = JsonSerializer.Serialize(new
                        {
                            proposed = true,
                            status = "Ready for 1-click user confirmation in UI",
                            action = fnName
                        });
                    }

                    JsonElement parsedToolResult;
                    try
                    {
                        parsedToolResult = JsonSerializer.Deserialize<JsonElement>(readResultJson ?? "{}");
                    }
                    catch
                    {
                        parsedToolResult = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(new { output = readResultJson ?? "" }));
                    }

                    responseParts.Add(new
                    {
                        functionResponse = new
                        {
                            name = fnName,
                            response = new { result = parsedToolResult }
                        }
                    });
                }

                // If only propose_* tools were called and we already have a text reply (or no read tools need follow-up), we only need another turn if TextReply is empty or a query_* tool ran!
                if (!executedAnyReadTool && !string.IsNullOrWhiteSpace(finalResult.TextReply))
                    break;

                contents.Add(JsonSerializer.Deserialize<JsonElement>(modelContent.GetRawText()));
                contents.Add(new
                {
                    role = "user",
                    parts = responseParts
                });
            }

            return finalResult;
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
