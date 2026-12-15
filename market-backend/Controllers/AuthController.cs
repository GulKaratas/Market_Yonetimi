using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using MarketApi.Data;
using MarketApi.DTOs;
using MarketApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace MarketApi.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly MarketDbContext _db;
    private readonly IConfiguration _config;

    public AuthController(MarketDbContext db, IConfiguration config)
    {
        _db = db;
        _config = config;
    }

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterDto dto)
    {
        var email = dto.Email.Trim().ToLowerInvariant();
        if (await _db.Users.AnyAsync(u => u.Email == email))
        {
            return Conflict(new { message = "Bu e-posta ile kayıt zaten var." });
        }

        var user = new User
        {
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password),
            DisplayName = string.IsNullOrWhiteSpace(dto.DisplayName)
                ? null
                : dto.DisplayName.Trim(),
        };
        _db.Users.Add(user);
        await _db.SaveChangesAsync();
        return StatusCode(201, BuildResponse(user));
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginDto dto)
    {
        var email = dto.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email);
        if (user is null ||
            !BCrypt.Net.BCrypt.Verify(dto.Password, user.PasswordHash))
        {
            return Unauthorized(new { message = "E-posta veya şifre hatalı." });
        }
        return Ok(BuildResponse(user));
    }

    private AuthResponse BuildResponse(User user)
    {
        var secret = _config["Jwt:Secret"] ?? "dev-secret-change-me-0123456789-abcdef";
        var issuer = _config["Jwt:Issuer"] ?? "MarketApi";
        var audience = _config["Jwt:Audience"] ?? "MarketApp";
        var expiryMinutes = double.TryParse(_config["Jwt:ExpiryMinutes"], out var parsed)
            ? parsed
            : 10080;

        var now = DateTime.UtcNow;
        var expires = now.AddMinutes(expiryMinutes);
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new Claim("name", user.DisplayName ?? user.Email),
        };
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret));
        var token = new JwtSecurityToken(
            issuer,
            audience,
            claims,
            now,
            expires,
            new SigningCredentials(key, SecurityAlgorithms.HmacSha256));

        return new AuthResponse(
            new JwtSecurityTokenHandler().WriteToken(token),
            user.Email,
            user.DisplayName,
            expires);
    }
}