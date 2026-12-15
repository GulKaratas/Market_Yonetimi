using System.ComponentModel.DataAnnotations;

namespace MarketApi.DTOs;

public class RegisterDto
{
    [Required(ErrorMessage = "E-posta zorunludur.")]
    [EmailAddress(ErrorMessage = "Geçerli bir e-posta girin.")]
    public string Email { get; set; } = "";

    [Required(ErrorMessage = "Şifre zorunludur.")]
    [StringLength(100, MinimumLength = 6, ErrorMessage = "Şifre en az 6 karakter olmalı.")]
    public string Password { get; set; } = "";

    [StringLength(100)]
    public string? DisplayName { get; set; }
}

public class LoginDto
{
    [Required]
    [EmailAddress]
    public string Email { get; set; } = "";

    [Required]
    public string Password { get; set; } = "";
}

public record AuthResponse(
    string Token,
    string Email,
    string? DisplayName,
    DateTime ExpiresAt);