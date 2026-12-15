using MarketApi.Data;
using Microsoft.AspNetCore.Authorization;
using MarketApi.DTOs;
using MarketApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MarketApi.Controllers;

[ApiController]
[Route("api/store")]
public class StoreSettingsController : ControllerBase
{
    private readonly MarketDbContext _db;

    public StoreSettingsController(MarketDbContext db)
    {
        _db = db;
    }

    [HttpGet("settings")]
    public async Task<ActionResult<StoreSettingsDto>> GetSettings()
    {
        var settings = await _db.StoreSettings.FirstOrDefaultAsync(s => s.Id == 1);
        return Ok(new StoreSettingsDto
        {
            MarketName = settings?.MarketName ?? "Bizim Market",
        });
    }

    [Authorize]
    [HttpPut("settings")]
    public async Task<ActionResult<StoreSettingsDto>> UpdateSettings(StoreSettingsDto dto)
    {
        var name = dto.MarketName.Trim();
        if (name.Length == 0)
        {
            return BadRequest(new { message = "Market adı boş olamaz." });
        }

        var settings = await _db.StoreSettings.FirstOrDefaultAsync(s => s.Id == 1);
        if (settings is null)
        {
            settings = new StoreSettings { MarketName = name };
            _db.StoreSettings.Add(settings);
        }
        else
        {
            settings.MarketName = name;
            settings.UpdatedAt = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync();
        return Ok(new StoreSettingsDto { MarketName = settings.MarketName });
    }
}