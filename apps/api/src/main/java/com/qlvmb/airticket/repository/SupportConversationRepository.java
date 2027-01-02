package com.qlvmb.airticket.repository;

import com.qlvmb.airticket.domain.entity.SupportConversationEntity;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SupportConversationRepository extends JpaRepository<SupportConversationEntity, Long> {

  // Chỉ lấy mã: nạp cả dòng trước khi khóa sẽ khiến phiên làm việc giữ dữ liệu cũ.
  @Query("select max(c.id) from SupportConversationEntity c where c.customer.id = :customerId")
  Optional<Long> findLatestIdByCustomer(@Param("customerId") Long customerId);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select c from SupportConversationEntity c where c.id = :id")
  Optional<SupportConversationEntity> lockById(@Param("id") Long id);

  @EntityGraph(attributePaths = {"customer", "assignedStaff"})
  Page<SupportConversationEntity> findByStatusIn(Collection<String> statuses, Pageable pageable);

  @EntityGraph(attributePaths = {"customer", "assignedStaff"})
  Page<SupportConversationEntity> findByAssignedStaffIdAndStatus(Long staffId, String status, Pageable pageable);

  long countByStatus(String status);

  long countByAssignedStaffIdAndStatus(Long staffId, String status);

  @Query("""
      select c.id from SupportConversationEntity c
      where c.status <> 'CLOSED' and c.lastMessageAt < :cutoff
      order by c.id
      """)
  List<Long> findIdleIds(@Param("cutoff") OffsetDateTime cutoff);

  // Người nhận báo tin là các tài khoản đang hoạt động có quyền hỗ trợ.
  @Query("""
      select distinct u.email from UserAccountEntity u
      join u.roles role
      join role.permissions permission
      where permission.code = :permission and u.status = 'active' and u.lockedAt is null
      """)
  List<String> findActiveEmailsByPermission(@Param("permission") String permission);
}
